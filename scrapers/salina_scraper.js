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
console.log('🚀 Salina Fashion Scraper');

import { loadScraperConfig } from './scraper_utils.js';
const { normalizeColor, unknownColors, shouldSkip, detectCategory, detectStyle, detectFit, detectFabric, detectPattern, detectDesignDetails, reportScraperFinished } = await loadScraperConfig(db);

const sizeMapping = {
  'Y': ['XS'], '0': ['S'], '1': ['M'], '2': ['L'], '3': ['XL'], '4': ['XXL'], '5': ['XXXL'],
  '34': ['XS'], '36': ['XS','S'], '38': ['S','M'], '40': ['M','L'], '42': ['L','XL'], '44': ['XL','XXL'], '46': ['XXL','XXXL'], '48': ['XXXL'], '50': ['XXXL']
};
function normalizeSize(s) {
  if (!s) return [];
  const val = s.toString().toUpperCase().trim();
  if (/^(XS|S|M|L|XL|XXL|XXXL|2XL|3XL)$/i.test(val)) return [val.toUpperCase()];
  if (/ONE.?SIZE/i.test(val)) return ['ONE SIZE'];
  if (/^L-?XL$/i.test(val)) return ['L','XL'];
  if (/^S-?M$/i.test(val)) return ['S','M'];
  if (sizeMapping[val]) return sizeMapping[val];
  return [val]; // שמור כפי שהוא אם לא ידוע
}

// ======================================================================
// איסוף קישורים
// ======================================================================

// עוזר: חילוץ post IDs מה-DOM הנוכחי (Elementor loop-item classes)
async function extractPostIds(page) {
  return await page.evaluate(() => {
    const ids = [];
    document.querySelectorAll('.e-loop-item').forEach(el => {
      const m = el.className.match(/e-loop-item-(\d+)/);
      if (m) ids.push(m[1]);
    });
    return [...new Set(ids)];
  });
}

// עוזר: גלילה כדי לטעון תוכן lazy
async function scrollToLoad(page) {
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(800);
  }
  await page.waitForTimeout(1000);
}

// עוזר: מחפש ולוחץ על כפתור "טען עוד" אם קיים וגלוי. מחזיר true אם לחץ בהצלחה
async function clickLoadMoreButton(page) {
  return await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('a, button'));
    const btn = candidates.find(el => {
      const text = (el.textContent || '').trim();
      const cls = el.className || '';
      const isVisible = el.offsetParent !== null;
      if (!isVisible) return false;
      return /טען עוד|הצג עוד|עוד מוצרים|load\s*more/i.test(text) || /e-load-more|load-more/i.test(cls);
    });
    if (btn) {
      btn.scrollIntoView({ block: 'center' });
      btn.click();
      return true;
    }
    return false;
  });
}

// שולף URL לכל post ID דרך WP REST API ומוסיף ל-allUrls
async function resolveUrlsForIds(page, ids, allUrls) {
  for (const id of ids) {
    try {
      const apiUrl = `https://salinafashion.com/wp-json/wp/v2/product/${id}?_fields=link`;
      const resp = await page.evaluate(async (u) => {
        const r = await fetch(u);
        if (!r.ok) return null;
        const d = await r.json();
        return d.link || null;
      }, apiUrl);
      if (resp && resp.includes('salinafashion.com')) {
        allUrls.add(resp.split('?')[0]);
      }
    } catch(_) {}
  }
}

// אסטרטגיה 0 (חדשה, ראשית ומועדפת): שליפה ישירה דרך WordPress REST API עם דפדוף אמיתי.
// הגריד של Elementor באתר הזה מוגבל ל-100 מוצרים בלי שום מנגנון דפדוף בצד הלקוח (לא כפתור
// ולא מספרי עמודים) - אז במקום להסתמך על הרינדור הוויזואלי, שולפים ישירות מה-API הרשמי
// של וורדפרס (שכבר בשימוש בקוד הקיים לפענוח קישורים לפי ID, כך שידוע שהוא פתוח ועובד).
async function getAllProductUrlsViaRestApi(page) {
  const allUrls = new Set();
  const PER_PAGE = 100;
  const MAX_PAGES = parseInt(process.env.SCRAPER_MAX_PAGES) || 50;

  // צריך context של דף טעון כדי שה-fetch מהדפדפן יעבוד בלי בעיות CORS
  await page.goto('https://salinafashion.com/shop/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1000);

  for (let p = 1; p <= MAX_PAGES; p++) {
    const apiUrl = `https://salinafashion.com/wp-json/wp/v2/product?per_page=${PER_PAGE}&page=${p}&_fields=link,id&status=publish`;
    const data = await page.evaluate(async (u) => {
      try {
        const r = await fetch(u);
        if (!r.ok) return { items: [], totalPages: 0, status: r.status };
        const totalPages = parseInt(r.headers.get('X-WP-TotalPages') || '1');
        const items = await r.json();
        return { items: Array.isArray(items) ? items : [], totalPages, status: r.status };
      } catch (e) {
        return { items: [], totalPages: 0, status: 0 };
      }
    }, apiUrl);

    if (!data.items || data.items.length === 0) {
      console.log(`  ⏹ REST עמוד ${p}: ריק (status ${data.status}) — עוצר`);
      break;
    }

    data.items.forEach(item => { if (item.link) allUrls.add(item.link.split('?')[0]); });
    console.log(`  → REST עמוד ${p}: ${data.items.length} מוצרים (סה"כ ייחודי: ${allUrls.size} מתוך ${data.totalPages} עמודים)`);

    if (p >= data.totalPages) break;
    await page.waitForTimeout(400); // עדינות כלפי השרת
  }

  if (allUrls.size === 0) {
    console.log('  ℹ ה-REST API לא החזיר תוצאות — עובר לאסטרטגיה הבאה');
    return null; // מאותת לקוד הקורא לעבור ל-fallback
  }
  return [...allUrls];
}

// אסטרטגיה 1 (fallback): לחיצה חוזרת על כפתור "טען עוד" (Elementor Load-More AJAX)
// זה נחוץ כי לאתר אין בהכרח קישורי /page/N/ אמיתיים - הפאג'ינציה מבוססת JS בלבד
async function getAllProductUrlsViaLoadMore(page) {
  const allUrls = new Set();
  const seenIds = new Set();
  const MAX_CLICKS = parseInt(process.env.SCRAPER_MAX_PAGES) || 50;

  await page.goto('https://salinafashion.com/shop/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(3000);
  await scrollToLoad(page);

  let ids = await extractPostIds(page);
  ids.forEach(id => seenIds.add(id));
  console.log(`  → טעינה ראשונית: ${ids.length} מוצרים (סה"כ ייחודיים: ${seenIds.size})`);

  // בדיקה שיש בכלל כפתור "טען עוד" - אם אין, זו לא האסטרטגיה הנכונה לאתר הזה
  const hasLoadMoreAtAll = await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('a, button'));
    return candidates.some(el => {
      const text = (el.textContent || '').trim();
      const cls = el.className || '';
      return /טען עוד|הצג עוד|עוד מוצרים|load\s*more/i.test(text) || /e-load-more|load-more/i.test(cls);
    });
  });
  if (!hasLoadMoreAtAll) {
    console.log('  ℹ לא נמצא כפתור "טען עוד" - עובר לאסטרטגיית עמודים רגילה');
    return null; // מאותת לקוד הקורא לעבור ל-fallback
  }

  let clicks = 1;
  while (clicks < MAX_CLICKS) {
    const didClick = await clickLoadMoreButton(page);
    if (!didClick) {
      console.log('  ⏹ הכפתור "טען עוד" נעלם - כל המוצרים נטענו');
      break;
    }
    await page.waitForTimeout(2500);
    await scrollToLoad(page);
    const newIds = await extractPostIds(page);
    const before = seenIds.size;
    newIds.forEach(id => seenIds.add(id));
    clicks++;
    console.log(`  → לחיצה ${clicks}: סה"כ מוצרים ייחודיים: ${seenIds.size}`);
    if (seenIds.size === before) {
      console.log('  ⏹ לחיצה לא הוסיפה מוצרים חדשים - עוצר (מניעת לולאה תקועה)');
      break;
    }
  }

  console.log(`\n  📦 שולף URLs עבור ${seenIds.size} מוצרים...`);
  await resolveUrlsForIds(page, [...seenIds], allUrls);
  return [...allUrls];
}

// אסטרטגיה 2 (fallback מקורי): ניווט לפי /page/N/ עם בדיקת קישור "עמוד הבא"
async function getAllProductUrlsViaPages(page) {
  console.log('\n📂 איסוף קישורים מ-salinafashion.com (עמודים)...\n');
  const allUrls = new Set();
  const MAX_PAGES = parseInt(process.env.SCRAPER_MAX_PAGES) || 50;

  for (let p = 1; p <= MAX_PAGES; p++) {
    const url = p === 1
      ? 'https://salinafashion.com/shop/'
      : `https://salinafashion.com/shop/page/${p}/`;
    try {
      console.log(`  → עמוד ${p}`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(3000);
      await scrollToLoad(page);

      const postIds = await extractPostIds(page);

      if (postIds.length === 0) {
        console.log(`    ⏹ אין מוצרים — עוצר`);
        break;
      }

      console.log(`    📦 נמצאו ${postIds.length} post IDs — שולף URLs...`);
      await resolveUrlsForIds(page, postIds, allUrls);
      console.log(`    ✓ סה"כ: ${allUrls.size}`);

      // אם אין עמוד הבא — עצור
      const hasNext = await page.evaluate((p) => {
        return !!document.querySelector(`.page-numbers a[href*="/page/${p+1}/"], .next.page-numbers`);
      }, p);
      if (!hasNext) break;

    } catch(e) {
      console.log(`    ⏹ שגיאה: ${e.message.substring(0, 50)}`);
      break;
    }
  }

  return [...allUrls];
}

// פונקציה ראשית - מנסה קודם REST API (הכי אמין), ואז "טען עוד", ולבסוף ניווט לפי עמודים
async function getAllProductUrls(page) {
  console.log('\n📂 איסוף קישורים מ-salinafashion.com...\n');
  let result = null;

  try {
    result = await getAllProductUrlsViaRestApi(page);
  } catch (e) {
    console.log(`  ⚠ שגיאה ב-REST API: ${e.message.substring(0, 80)} - עובר ל-fallback`);
    result = null;
  }

  if (result === null) {
    try {
      result = await getAllProductUrlsViaLoadMore(page);
    } catch (e) {
      console.log(`  ⚠ שגיאה באסטרטגיית "טען עוד": ${e.message.substring(0, 80)} - עובר ל-fallback`);
      result = null;
    }
  }

  if (result === null) {
    result = await getAllProductUrlsViaPages(page);
  }

  console.log(`\n  ✓ סה"כ: ${result.length} קישורים\n`);
  return result;
}

// ======================================================================
// סריקת מוצר
// ======================================================================
async function scrapeProduct(page, url) {
  const shortUrl = url.split('/shop/')[1]?.substring(0, 40) || url.substring(0, 50);
  console.log(`\n🔍 ${shortUrl}...`);

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.waitForTimeout(2500);

    // המתן למידות/צבעים
    try {
      await page.waitForSelector('.wd-swatch, .variations', { timeout: 7000 });
    } catch(e) {}
    await page.waitForTimeout(800);

    // שלב 1: חלץ נתונים בסיסיים
    const data = await page.evaluate(() => {
      // כותרת
      const title = document.querySelector('h1.product_title, h1.entry-title, .wd-entities-title')
        ?.innerText?.trim() || '';

      // מחיר
      let price = 0, originalPrice = null;
      const priceEl = document.querySelector('p.price, .price');
      if (priceEl) {
        const ins = priceEl.querySelector('ins .woocommerce-Price-amount bdi');
        const del = priceEl.querySelector('del .woocommerce-Price-amount bdi');
        const regular = priceEl.querySelector('.woocommerce-Price-amount bdi');
        if (ins) {
          price = parseFloat(ins.textContent.replace(/[^\d.]/g, '')) || 0;
          if (del) originalPrice = parseFloat(del.textContent.replace(/[^\d.]/g, '')) || null;
        } else if (regular) {
          price = parseFloat(regular.textContent.replace(/[^\d.]/g, '')) || 0;
        }
      }

      // תמונות
      const images = [];
      const seen = new Set();
      const addImg = (src) => {
        if (!src || src.startsWith('data:') || seen.has(src)) return;
        if (!src.includes('salinafashion.com')) return;
        if (src.includes('-150x') || src.includes('-300x') || src.includes('-100x')) return;
        seen.add(src); images.push(src);
      };
      document.querySelectorAll('.rtwpvg-gallery-image img').forEach(img => {
        addImg(img.getAttribute('data-large_image') || img.getAttribute('data-src') || img.src);
      });
      document.querySelectorAll('.woocommerce-product-gallery__image img').forEach(img => {
        addImg(img.getAttribute('data-large_image') || img.getAttribute('data-src') || img.src);
      });
      // גלריית Jet Woo Builder (swiper) — בשימוש באתר salinafashion.com
      // תמונה ראשית (jet-woo-product-gallery__image) היא ברזולוציה מלאה — מקור עדיף
      document.querySelectorAll('.jet-woo-product-gallery__image img').forEach(img => {
        addImg(img.getAttribute('data-large_image') || img.getAttribute('data-src') || img.src);
      });
      // thumbnails כ-fallback בלבד — רק אם הגלריה הראשית לא נמצאה
      if (images.length === 0) {
        document.querySelectorAll('.jet-woo-swiper-control-thumbs__item-image img, .jet-gallery-swiper-thumb img').forEach(img => {
          addImg(img.getAttribute('data-large_image') || img.getAttribute('data-src') || img.src);
        });
      }

      // תיאור
      const description = (
        document.querySelector('.woocommerce-Tabs-panel--description .wd-scroll-content') ||
        document.querySelector('.woocommerce-product-details__short-description')
      )?.innerText?.trim() || '';

      // צבעים — swatches של pa_color
      const colorSwatches = [];
      document.querySelectorAll('[data-id="pa_color"] .wd-swatch, [data-attribute_name="attribute_pa_color"] .wd-swatch').forEach(el => {
        const title = el.getAttribute('title') || el.querySelector('.wd-swatch-text')?.innerText?.trim() || '';
        if (title) colorSwatches.push(title.trim());
      });

      // מידות כלליות — כל המידות הקיימות
      const allSizeEls = [];
      document.querySelectorAll('[data-id="pa_size"] .wd-swatch, [data-attribute_name="attribute_pa_size"] .wd-swatch').forEach(el => {
        const t = el.getAttribute('title') || el.querySelector('.wd-swatch-text')?.innerText?.trim() || '';
        if (t) allSizeEls.push(t.trim());
      });

      // בדוק ONE SIZE בטקסט
      const bodyText = document.body?.innerText || '';
      const isOneSize = /ONE\s*SIZE/i.test(bodyText) && allSizeEls.length === 0;

      return { title, price, originalPrice, images, description, colorSwatches, allSizeEls, isOneSize };
    });

    if (!data.title) { console.log('  ✗ אין כותרת'); return null; }
    if (shouldSkip(data.title)) { console.log(`  ⏭️ דלג: ${data.title.substring(0, 30)}`); return null; }

    // שלב 2: לחץ על כל צבע ואסוף מידות זמינות
    const colorSizesMap = {};
    const availableSizes = new Set();
    const allSizesSet = new Set();

    // ONE SIZE — מוצר במידה אחת
    if (data.isOneSize) {
      allSizesSet.add('ONE SIZE');
      console.log(`    📏 ONE SIZE`);
      // לחץ על כל צבע ובדוק מלאי
      for (const colorName of data.colorSwatches) {
        try {
          await page.evaluate((name) => {
            const swatches = document.querySelectorAll('[data-id="pa_color"] .wd-swatch');
            for (const el of swatches) {
              const t = el.getAttribute('title') || el.querySelector('.wd-swatch-text')?.innerText?.trim() || '';
              if (t.trim() === name) { el.click(); return; }
            }
          }, colorName);
          await page.waitForTimeout(800);

          const inStock = await page.evaluate(() => {
            const avail = document.querySelector('.woocommerce-variation-availability');
            if (!avail) return true;
            return !avail.innerText.includes('אזל') && !avail.innerText.includes('אין במלאי');
          });

          const normalColor = normalizeColor(colorName) !== 'אחר' ? normalizeColor(colorName) : colorName;
          console.log(`    🎨 ${colorName} → ${inStock ? '✓' : '✗'}`);
          if (inStock) {
            colorSizesMap[normalColor] = ['ONE SIZE'];
            availableSizes.add('ONE SIZE');
          }
        } catch(e) {
          console.log(`    ⚠️ ${colorName}: ${e.message.substring(0,30)}`);
        }
      }
    } else if (data.colorSwatches.length > 0) {
      for (const colorName of data.colorSwatches) {
        try {
          // לחץ על ה-swatch של הצבע
          await page.evaluate((name) => {
            const swatches = document.querySelectorAll('[data-id="pa_color"] .wd-swatch, [data-attribute_name="attribute_pa_color"] .wd-swatch');
            for (const el of swatches) {
              const t = el.getAttribute('title') || el.querySelector('.wd-swatch-text')?.innerText?.trim() || '';
              if (t.trim() === name) { el.click(); return; }
            }
          }, colorName);
          await page.waitForTimeout(1000);

          // קרא מידות זמינות אחרי הלחיצה
          const sizesForColor = await page.evaluate(() => {
            const sizes = [];
            document.querySelectorAll('[data-id="pa_size"] .wd-swatch, [data-attribute_name="attribute_pa_size"] .wd-swatch').forEach(el => {
              const t = el.getAttribute('title') || el.querySelector('.wd-swatch-text')?.innerText?.trim() || '';
              const disabled = el.classList.contains('wd-out-of-stock') || el.classList.contains('wd-disabled');
              if (t) sizes.push({ name: t.trim(), disabled });
            });
            return sizes;
          });

          const normalColor = normalizeColor(colorName) !== 'אחר' ? normalizeColor(colorName) : colorName;
          const avail = [];
          const allForColor = [];

          for (const s of sizesForColor) {
            const norm = normalizeSize(s.name);
            norm.forEach(n => allForColor.push(n));
            allForColor.forEach(n => allSizesSet.add(n));
            if (!s.disabled) {
              norm.forEach(n => { avail.push(n); availableSizes.add(n); });
            }
          }

          if (avail.length > 0) colorSizesMap[normalColor] = avail;
          console.log(`    🎨 ${colorName} (${normalColor}): ${sizesForColor.map(s => (s.disabled?'✗':'✓')+s.name).join(' | ')}`);
        } catch(e) {
          console.log(`    ⚠️ שגיאה בצבע ${colorName}: ${e.message.substring(0,40)}`);
        }
      }
    } else {
      // אין צבעים — קרא מידות ישירות (רק מ-pa_size, לא מ-pa_color)
      const sizes = await page.evaluate(() => {
        const res = [];
        // נסה קודם pa_size ספציפי
        let sizeEls = document.querySelectorAll('[data-id="pa_size"] .wd-swatch, [data-attribute_name="attribute_pa_size"] .wd-swatch');
        // fallback — כל .wd-swatches-product שאינו צבע
        if (!sizeEls.length) {
          sizeEls = document.querySelectorAll('.wd-swatches-product:not([data-id="pa_color"]):not([data-attribute_name="attribute_pa_color"]) .wd-swatch');
        }
        sizeEls.forEach(el => {
          const t = el.getAttribute('title') || el.querySelector('.wd-swatch-text')?.innerText?.trim() || '';
          const disabled = el.classList.contains('wd-out-of-stock') || el.classList.contains('wd-disabled');
          if (t) res.push({ name: t.trim(), disabled });
        });
        return res;
      });
      sizes.forEach(s => {
        normalizeSize(s.name).forEach(n => {
          allSizesSet.add(n);
          if (!s.disabled) availableSizes.add(n);
        });
      });
    }

    // צבע ראשי מהכותרת
    let mainColor = null;
    const colors = Object.keys(colorSizesMap);
    if (colors.length === 1) {
      mainColor = colors[0];
    } else if (colors.length > 1) {
      for (const word of data.title.split(/[\s\-–,/]+/)) {
        const c = normalizeColor(word.toLowerCase().trim());
        if (c && c !== 'אחר') { mainColor = c; break; }
      }
    }
    if (!mainColor) {
      const c = normalizeColor(data.title);
      if (c && c !== 'אחר') mainColor = c;
    }

    const uniqueSizes = [...availableSizes];
    const allUniqueSizes = [...allSizesSet];

    if (uniqueSizes.length === 0) {
      console.log(`  ⚠️ אין מידות במלאי כרגע — שומר בכל זאת עם רשימת מידות ריקה`);
    }

    const category    = detectCategory(data.title);
    const style       = detectStyle(data.title, data.description);
    const fit         = detectFit(data.title, data.description);
    const pattern     = detectPattern(data.title, data.description);
    const fabric      = detectFabric(data.title, data.description);
    const designDetails = detectDesignDetails(data.title, data.description);

    console.log(`  ✓ ${data.title.substring(0, 40)}`);
    console.log(`    💰 ₪${data.price}${data.originalPrice ? ` (מקור: ₪${data.originalPrice}) SALE!` : ''} | 🎨 ${mainColor || '-'} | 📏 ${uniqueSizes.join(',') || '-'} | 🖼️ ${data.images.length}`);
    console.log(`    📁 ${category || '-'} | סגנון: ${style || '-'} | גיזרה: ${fit || '-'} | בד: ${fabric || '-'}`);

    return {
      title: data.title,
      price: data.price,
      originalPrice: data.originalPrice,
      images: data.images,
      sizes: uniqueSizes,
      allSizes: allUniqueSizes,
      mainColor,
      colors: colors.length > 0 ? colors : (mainColor ? [mainColor] : []),
      colorSizes: colorSizesMap,
      category, style, fit, pattern, fabric, designDetails,
      description: data.description,
      url,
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
         title          = EXCLUDED.title,
         price          = EXCLUDED.price,
         original_price = EXCLUDED.original_price,
         image_url      = EXCLUDED.image_url,
         images         = EXCLUDED.images,
         sizes          = EXCLUDED.sizes,
         color          = CASE WHEN products.tagged_fields @> ARRAY['color']          THEN products.color          ELSE EXCLUDED.color          END,
         colors         = EXCLUDED.colors,
         style          = CASE WHEN products.tagged_fields @> ARRAY['style']          THEN products.style          ELSE EXCLUDED.style          END,
         fit            = CASE WHEN products.tagged_fields @> ARRAY['fit']            THEN products.fit            ELSE EXCLUDED.fit            END,
         category       = CASE WHEN products.tagged_fields @> ARRAY['category']       THEN products.category       ELSE EXCLUDED.category       END,
         description    = EXCLUDED.description,
         color_sizes    = EXCLUDED.color_sizes,
         pattern        = CASE WHEN products.tagged_fields @> ARRAY['pattern']        THEN products.pattern        ELSE EXCLUDED.pattern        END,
         fabric         = CASE WHEN products.tagged_fields @> ARRAY['fabric']         THEN products.fabric         ELSE EXCLUDED.fabric         END,
         design_details = CASE WHEN products.tagged_fields @> ARRAY['design_details'] THEN products.design_details ELSE EXCLUDED.design_details END,
         all_sizes      = EXCLUDED.all_sizes,
         last_seen      = NOW(),
         tagged_fields  = (
           SELECT COALESCE(array_agg(DISTINCT f), '{}') FROM unnest(
             COALESCE(products.tagged_fields, ARRAY[]::TEXT[]) ||
             CASE WHEN EXCLUDED.style IS NOT NULL          THEN ARRAY['style']          ELSE ARRAY[]::TEXT[] END ||
             CASE WHEN EXCLUDED.category IS NOT NULL       THEN ARRAY['category']       ELSE ARRAY[]::TEXT[] END ||
             CASE WHEN EXCLUDED.fit IS NOT NULL            THEN ARRAY['fit']            ELSE ARRAY[]::TEXT[] END ||
             CASE WHEN EXCLUDED.fabric IS NOT NULL         THEN ARRAY['fabric']         ELSE ARRAY[]::TEXT[] END ||
             CASE WHEN EXCLUDED.pattern IS NOT NULL        THEN ARRAY['pattern']        ELSE ARRAY[]::TEXT[] END ||
             CASE WHEN EXCLUDED.color IS NOT NULL          THEN ARRAY['color']          ELSE ARRAY[]::TEXT[] END ||
             CASE WHEN cardinality(COALESCE(EXCLUDED.design_details, ARRAY[]::TEXT[])) > 0 THEN ARRAY['design_details'] ELSE ARRAY[]::TEXT[] END
           ) AS f
         ),
         price_dropped_at = CASE
           WHEN EXCLUDED.original_price IS NOT NULL
            AND EXCLUDED.original_price > EXCLUDED.price * 1.10
            AND (products.original_price IS NULL OR products.original_price <= products.price * 1.10)
           THEN NOW()
           ELSE products.price_dropped_at
         END`,
      ['SALINA', product.title, product.price || 0, product.originalPrice || null,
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

  const mi = await db.query(`SELECT COUNT(*) as c FROM products WHERE store='SALINA' AND (images IS NULL OR array_length(images,1)=0)`);
  if (parseInt(mi.rows[0].c) > 0) problems.push(`⚠️ ללא תמונות: ${mi.rows[0].c}`);

  const ms = await db.query(`SELECT COUNT(*) as c FROM products WHERE store='SALINA' AND (sizes IS NULL OR array_length(sizes,1)=0)`);
  if (parseInt(ms.rows[0].c) > 0) problems.push(`⚠️ ללא מידות: ${ms.rows[0].c}`);

  const total = await db.query(`SELECT COUNT(*) as c FROM products WHERE store='SALINA'`);
  console.log(`\n📊 סה"כ SALINA ב-DB: ${total.rows[0].c}`);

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
async function launchBrowser() {
  const browser = await chromium.launch({
    headless: true,
    slowMo: 30,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--disable-dev-shm-usage',
      '--disable-web-security',
      '--lang=he-IL,he,en-US,en',
    ]
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    viewport: { width: 1920, height: 1080 },
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    extraHTTPHeaders: {
      'Accept-Language': 'he-IL,he;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'sec-ch-ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
    }
  });
  const page = await context.newPage();
  return { browser, context, page };
}

let { browser, context, page } = await launchBrowser();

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
    const dbCountResult = await db.query(`SELECT COUNT(*) as c FROM products WHERE store='SALINA' AND (banned IS NULL OR banned = false) AND (hidden_stale IS NULL OR hidden_stale = false)`);
    const dbCount = parseInt(dbCountResult.rows[0].c) || 0;
    if (dbCount > 0 && foundUrls.length < dbCount * 0.4) {
      console.log(`⚠️ נאספו רק ${foundUrls.length} כתובות מתוך ${dbCount} מוצרים פעילים ב-DB (פחות מ-40%) — נראה כמו איסוף חלקי, דילוג על reportScraperFinished`);
    } else {
      await reportScraperFinished(db, 'SALINA', foundUrls);
    }
  }

  await runHealthCheck();

} finally {
  await browser.close();
  await db.end();
}