import 'dotenv/config';
import { chromium } from 'playwright';
import pkg from 'pg';
console.log("ENV DATABASE_URL =", process.env.DATABASE_URL ? "SET" : "MISSING");
const { Client } = pkg;

const connStr = process.env.DATABASE_URL;
const useSSL = connStr && (connStr.includes('rlwy.net') || connStr.includes('amazonaws.com') || connStr.includes('supabase'));

const db = new Client({
  connectionString: connStr,
  ssl: useSSL ? { rejectUnauthorized: false } : undefined,
});

await db.connect();
console.log('🚀 EuropIsrael Scraper');

import { loadScraperConfig } from './scraper_utils.js';
const { normalizeColor, unknownColors, shouldSkip, detectCategory, detectStyle, detectFit, detectFabric, detectPattern, detectDesignDetails, reportScraperFinished } = await loadScraperConfig(db);

const STORE = 'EUROPISRAEL';
const BASE  = 'https://europisrael.com';

// ======================================================================
// איסוף קישורים
// ======================================================================
async function getPageUrls(page, url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
      } catch {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(3000);
      }
      const height = await page.evaluate(() => document.body?.scrollHeight || 0).catch(() => 0);
      for (let y = 0; y <= height; y += 300) {
        await page.evaluate(y => window.scrollTo(0, y), y).catch(() => {});
        await page.waitForTimeout(150);
      }
      await page.waitForTimeout(1500);

      const urls = await page.evaluate((base) =>
        [...document.querySelectorAll('a.woocommerce-LoopProduct-link, .products .product a')]
          .map(a => a.href.split('?')[0])
          .filter(h => h.includes(base) && !h.endsWith('/shop/') && !h.includes('/page/') && !h.includes('/product-category/') && h !== base + '/')
          .filter((v, i, a) => a.indexOf(v) === i)
      , BASE).catch(() => []);

      if (urls.length > 0) return urls;
      if (attempt < 3) {
        console.log(`    ⚠️ ניסיון ${attempt} — 0 קישורים, מנסה שוב...`);
        await page.waitForTimeout(3000 * attempt);
      }
    } catch(e) {
      if (attempt < 3) { await page.waitForTimeout(3000 * attempt); }
    }
  }
  return [];
}

async function getAllProductUrls(page) {
  // ===== TEST MODE — הסר את השורות הבאות להחזרה לרגיל =====
  //console.log('\n🧪 TEST MODE — מוצר בודד\n');
  //return ['https://europisrael.com/product/%d7%a9%d7%9e%d7%9c%d7%aa-%d7%a4%d7%9c%d7%99%d7%a1%d7%94-%d7%91%d7%92%d7%99%d7%96%d7%a8%d7%94-%d7%99%d7%a9%d7%a8%d7%94-%d7%a2%d7%9d-%d7%9b%d7%a8%d7%99%d7%95%d7%aa-%d7%9b%d7%aa%d7%a4%d7%99%d7%99%d7%9d-2/'];
  // ===== END TEST MODE =====
  console.log('\n📂 איסוף קישורים מ-europisrael.com...\n');
  const allUrls = new Set();
  const MAX_PAGES = parseInt(process.env.SCRAPER_MAX_PAGES) || 50;

  for (let p = 1; p <= MAX_PAGES; p++) {
    const url = p === 1 ? `${BASE}/shop/` : `${BASE}/shop/page/${p}/`;
    console.log(`  → עמוד ${p}`);
    const urls = await getPageUrls(page, url);
    if (urls.length === 0) { console.log(`    ⏹ עמוד ריק — עוצר`); break; }
    urls.forEach(u => allUrls.add(u));
    console.log(`    ✓ ${urls.length} קישורים`);
    await page.waitForTimeout(500);
  }

  const result = [...allUrls];
  console.log(`  ✓ סה"כ: ${result.length} קישורים\n`);
  return result;
}

// ======================================================================
// גירוד מוצר
// ======================================================================
async function scrapeProduct(page, url) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);

    // כותרת
    const title = await page.$eval('h1.product_title, h1.entry-title', el => el.textContent.trim()).catch(() => '');
    if (!title) return null;
    if (shouldSkip(title)) { console.log(`  ⏭ מדלג: ${title.substring(0, 40)}`); return null; }

    // מחיר — מ-.price-wrapper או .price רגיל
    const priceData = await page.evaluate(() => {
      const clean = t => parseFloat((t || '').replace(/[^\d.]/g, '')) || 0;
      const wrapper = document.querySelector('.price-wrapper .price, .price-wrapper p.price, p.price');
      const ins = wrapper?.querySelector('ins .woocommerce-Price-amount bdi') || document.querySelector('.price ins .amount bdi');
      const del = wrapper?.querySelector('del .woocommerce-Price-amount bdi') || document.querySelector('.price del .amount bdi');
      const single = wrapper?.querySelector('.woocommerce-Price-amount bdi') || document.querySelector('.price .amount bdi');
      if (ins) return { price: clean(ins.textContent), original: del ? clean(del.textContent) : 0 };
      return { price: clean(single?.textContent), original: 0 };
    });
    if (!priceData.price) return null;

    // תיאור
    const description = await page.evaluate(() =>
      [...document.querySelectorAll('.product-short-description p, .woocommerce-product-details__short-description p')]
        .map(p => p.textContent.trim())
        .filter(Boolean)
        .join(' ')
    );

    // מידות — סנן option עם "אזל" בטקסט, שמור טקסט מלא נקי
    const VALID_SIZES = /^(XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|ONE SIZE|OS|FREE SIZE|\d{2,3})$/i;
    const sizes = await page.evaluate((validRe) => {
      const sel = document.querySelector('select#pa_size, select[name="attribute_pa_size"]');
      if (!sel) return [];
      return [...sel.options]
        .filter(o => o.value && o.className.includes('enabled') && !o.textContent.includes('אזל'))
        .map(o => o.textContent.replace(/\s*[-–|].*$/, '').trim().toUpperCase())
        .filter(s => new RegExp(validRe).test(s));
    }, VALID_SIZES.source);

    // כל המידות (כולל אזל — נקי ללא טקסט נוסף)
    const allSizes = await page.evaluate((validRe) => {
      const sel = document.querySelector('select#pa_size, select[name="attribute_pa_size"]');
      if (!sel) return [];
      return [...sel.options]
        .filter(o => o.value && o.className.includes('enabled'))
        .map(o => o.textContent.replace(/\s*[-–|].*$/, '').trim().toUpperCase())
        .filter(s => new RegExp(validRe).test(s));
    }, VALID_SIZES.source);

    // תמונות — מ-flickity gallery ו-woocommerce gallery
    const images = await page.evaluate(() => {
      const imgs = [
        ...document.querySelectorAll('.woocommerce-product-gallery__image a, .flickity-slider .slide a'),
      ];
      return imgs
        .map(a => a.getAttribute('href') || a.getAttribute('data-o_href'))
        .filter(Boolean)
        .filter((v, i, a) => a.indexOf(v) === i);
    });

    // צבע — חפש כל הצבעים בכותרת
    const titleWords = title.split(/[\s\-–]+/);
    const allColors  = [...new Set(
      titleWords.map(w => normalizeColor(w)).filter(c => c && c !== 'אחר')
    )];
    const mainColor  = allColors[allColors.length - 1]  // הצבע האחרון = ראשי
      || normalizeColor(description)
      || 'אחר';
    const category      = detectCategory(title, description);
    const style         = detectStyle(title, description);
    const fit           = detectFit(title, description);
    const pattern       = detectPattern(title, description);
    const fabric        = detectFabric(title, description);
    const designDetails = detectDesignDetails(title, description);

    const uniqueSizes    = [...new Set(sizes)];
    const allUniqueSizes = [...new Set(allSizes)];

    if (!uniqueSizes.length) { console.log(`  ⚠️ כל המידות אזלו כרגע — שומר בכל זאת עם רשימת מידות ריקה`); }
    if (!allUniqueSizes.length) { console.log(`  ⏭ מדלג — אין מידות`); return null; }

    console.log(`  ✓ ${title.substring(0, 40)}`);
    console.log(`    💰 ₪${priceData.price}${priceData.original ? ` (מקור: ₪${priceData.original})` : ''} | 🎨 ${mainColor || '-'} | 📏 ${uniqueSizes.join(',') || '-'} | 🖼️ ${images.length}`);

    return {
      title, price: priceData.price, originalPrice: priceData.original || null,
      images, sizes: uniqueSizes, allSizes: allUniqueSizes,
      mainColor, colors: mainColor && mainColor !== 'אחר' ? [mainColor] : [],
      colorSizes: {}, category, style, fit, pattern, fabric, designDetails,
      description, url,
    };
  } catch(err) {
    console.log(`  ✗ ${err.message.substring(0, 60)}`);
    return null;
  }
}

// ======================================================================
// שמירה ל-DB
// ======================================================================
async function saveProduct(product) {
  if (!product) return;
  try {
    await db.query(
      `INSERT INTO products (store, title, price, original_price, image_url, images, sizes, color, colors, style, fit, category, description, source_url, color_sizes, pattern, fabric, design_details, all_sizes, last_seen, first_seen)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW(),NOW())
       ON CONFLICT (source_url) DO UPDATE SET
         title=EXCLUDED.title, price=EXCLUDED.price, original_price=EXCLUDED.original_price,
         image_url=EXCLUDED.image_url, images=EXCLUDED.images, sizes=EXCLUDED.sizes,
         color=EXCLUDED.color, colors=EXCLUDED.colors, style=EXCLUDED.style, fit=EXCLUDED.fit,
         category=EXCLUDED.category, description=EXCLUDED.description,
         color_sizes=EXCLUDED.color_sizes, pattern=EXCLUDED.pattern, fabric=EXCLUDED.fabric,
         design_details=EXCLUDED.design_details, all_sizes=EXCLUDED.all_sizes, last_seen=NOW(),
         price_dropped_at = CASE
           WHEN EXCLUDED.original_price IS NOT NULL
            AND EXCLUDED.original_price > EXCLUDED.price * 1.10
            AND (products.original_price IS NULL OR products.original_price <= products.price * 1.10)
           THEN NOW()
           ELSE products.price_dropped_at
         END`,
      [STORE, product.title, product.price || 0, product.originalPrice || null,
       product.images[0] || '', product.images, product.sizes, product.mainColor,
       product.colors, product.style || null, product.fit || null, product.category,
       product.description || null, product.url, JSON.stringify(product.colorSizes),
       product.pattern || null, product.fabric || null,
       product.designDetails?.length ? product.designDetails : null,
       product.allSizes || []]
    );
    console.log('  💾 saved');
  } catch(err) {
    console.log(`  ✗ DB: ${err.message.substring(0, 60)}`);
  }
}

// ======================================================================
// health check
// ======================================================================
async function runHealthCheck() {
  console.log('\n🔍 בודק תקינות נתונים...');
  const problems = [];

  if (unknownColors.size > 0) {
    problems.push(`⚠️ צבעים לא מזוהים (${unknownColors.size}):`);
    for (const c of unknownColors) problems.push(`   ❓ "${c}"`);
  }

  const mi = await db.query(`SELECT COUNT(*) as c FROM products WHERE store=$1 AND (images IS NULL OR array_length(images,1)=0)`, [STORE]);
  if (parseInt(mi.rows[0].c) > 0) problems.push(`⚠️ ללא תמונות: ${mi.rows[0].c}`);

  const ms = await db.query(`SELECT COUNT(*) as c FROM products WHERE store=$1 AND (sizes IS NULL OR array_length(sizes,1)=0)`, [STORE]);
  if (parseInt(ms.rows[0].c) > 0) problems.push(`⚠️ ללא מידות: ${ms.rows[0].c}`);

  const total = await db.query(`SELECT COUNT(*) as c FROM products WHERE store=$1`, [STORE]);
  console.log(`\n📊 סה"כ ${STORE} ב-DB: ${total.rows[0].c}`);

  if (problems.length > 0) {
    console.log(`\n${'='.repeat(50)}\n🚨 בעיות:`);
    problems.forEach(p => console.log('   ' + p));
    console.log('='.repeat(50));
  } else {
    console.log('\n✅ הכל תקין!');
  }
}

// ======================================================================
// הרצה ראשית
// ======================================================================
const browser = await chromium.launch({
  headless: true,
  args: [
    '--no-sandbox', '--disable-setuid-sandbox',
    '--disable-blink-features=AutomationControlled',
    '--disable-dev-shm-usage', '--lang=he-IL,he,en-US,en',
  ],
});
const context = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  viewport: { width: 1440, height: 900 },
  locale: 'he-IL',
  timezoneId: 'Asia/Jerusalem',
});
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
});
const page = await context.newPage();

try {
  const urls = await getAllProductUrls(page);
  console.log(`\n${'='.repeat(50)}\n📊 Total: ${urls.length} products\n${'='.repeat(50)}`);

  const MAX_PRODUCTS = parseInt(process.env.SCRAPER_MAX_PRODUCTS) || 99999;
  let ok = 0, fail = 0;
  const savedUrls = [];

  for (let i = 0; i < Math.min(urls.length, MAX_PRODUCTS); i++) {
    console.log(`\n[${i + 1}/${Math.min(urls.length, MAX_PRODUCTS)}]`);
    const p = await scrapeProduct(page, urls[i]);
    if (p) { await saveProduct(p); ok++; if (p.url) savedUrls.push(p.url); } else fail++;
    await page.waitForTimeout(500);
  }

  console.log(`\n${'='.repeat(50)}\n🏁 Done: ✅ ${ok} | ❌ ${fail}\n${'='.repeat(50)}`);
  // ── דווח אילו מוצרים נמצאו — מסתיר מוצרים שירדו מהאתר אחרי 3 הרצות רצופות ──
  // (עד עכשיו הסורק הזה לא דיווח, ולכן מוצרים שנמחקו מהחנות נשארו באתר שלנו לנצח)
  const foundUrls = [...new Set([...urls, ...savedUrls])];
  if (urls.length === 0) {
    console.log('⚠️ לא נאספה אף כתובת מוצר — דילוג על reportScraperFinished למניעת הסתרה שגויה');
  } else if (urls.length > MAX_PRODUCTS) {
    console.log('🧪 ריצה חלקית (SCRAPER_MAX_PRODUCTS) — דילוג על reportScraperFinished');
  } else if (fail > urls.length * 0.5 && urls.length > 10) {
    console.log(`⚠️ יחס כישלונות גבוה (${fail}/${urls.length}) — דילוג על reportScraperFinished למניעת הסתרה שגויה`);
  } else {
    const dbCountResult = await db.query(`SELECT COUNT(*) as c FROM products WHERE store='EUROPISRAEL' AND (banned IS NULL OR banned = false) AND (hidden_stale IS NULL OR hidden_stale = false)`);
    const dbCount = parseInt(dbCountResult.rows[0].c) || 0;
    if (dbCount > 0 && foundUrls.length < dbCount * 0.4) {
      console.log(`⚠️ נאספו רק ${foundUrls.length} כתובות מתוך ${dbCount} מוצרים פעילים ב-DB (פחות מ-40%) — נראה כמו איסוף חלקי, דילוג על reportScraperFinished`);
    } else {
      await reportScraperFinished(db, 'EUROPISRAEL', foundUrls);
    }
  }

  await runHealthCheck();

} finally {
  await browser.close();
  await db.end();
}