import 'dotenv/config';
import pkg from 'pg';
import readline from 'node:readline/promises';
import { loadScraperConfig, DEFAULT_CATEGORIES } from './scrapers/scraper_utils.js';
const { Pool } = pkg;
if (!process.env.DATABASE_URL) { console.error('חסר DATABASE_URL (בקובץ .env או במשתנה סביבה)'); process.exit(1); }
const pool = globalThis.__FAKE_POOL__ || new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes('rlwy.net') ? { rejectUnauthorized: false } : undefined });
pool.on?.('error', e => console.error('אזהרת חיבור:', e.message));

// כינויים להוספה (איחוד עם הקיים - לא מוחק כלום). קטגוריה חדשה נוספת בסוף סדר הבדיקה.
const PLAN = {
  'ז׳קט': ['גקט', 'גק׳ט', 'גקטים'],
  'וסט': ['אפודה', 'אפודות'],
  'סריג': ['סריג', 'סריגים', 'גולף', 'גולפים'],
  "קפוצ'ון": ['קפוצון', 'קפשון', 'קפושון', 'פוטר', 'פוטרים'],
  'אביזרים': ['גרב', 'גרביים', 'גרבים', 'גומייה', 'גומיית', 'גומיות', 'תיק', 'תיקים'],
};

// apply=false: בדיקה בלבד (טרנזקציה שמבוטלת מיד, נמשכת שניות). apply=true: חיבור חדש וקצר שמבצע ושומר.
async function run(apply, verbose) {
  const client = await pool.connect();
  client.on('error', () => {});
  let ok = false;
  try {
    await client.query('BEGIN');
    for (const [name, extra] of Object.entries(PLAN)) {
      const r = await client.query(`SELECT id, aliases FROM scraper_config WHERE type='category' AND name=$1`, [name]);
      const exists = r.rows.length > 0;
      const base = exists ? (r.rows[0].aliases || []) : (DEFAULT_CATEGORIES[name] || []);
      const merged = [...new Set([...base, ...extra])];
      if (verbose) console.log(`${exists ? 'עדכון' : 'יצירה'} "${name}": נוספו [${merged.filter(a => !base.includes(a)).join(', ') || 'כלום'}]`);
      if (exists) await client.query(`UPDATE scraper_config SET aliases=$1, updated_at=NOW() WHERE id=$2`, [merged, r.rows[0].id]);
      else await client.query(`INSERT INTO scraper_config (type, name, aliases) VALUES ('category',$1,$2)`, [name, merged]);
    }
    const { detectCategory } = await loadScraperConfig(client);
    const rows = (await client.query(`SELECT id, store, title FROM products WHERE (category IS NULL OR category = '') AND (banned IS NOT TRUE)`)).rows;
    const nonProducts = rows.filter(r => /חידוש מועדון|החלפת מוצר/.test(r.title || ''));
    const npIds = new Set(nonProducts.map(r => r.id));
    const byCat = {}, left = [], upd = [];
    for (const p of rows) {
      if (npIds.has(p.id)) continue;
      const c = detectCategory(p.title);
      if (c) { byCat[c] = (byCat[c] || 0) + 1; upd.push([c, p.id]); } else left.push(p);
    }
    if (verbose) {
      console.log(`\nמוצרים בלי קטגוריה: ${rows.length} | יזוהו: ${upd.length}`);
      console.table(Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([קטגוריה, כמות]) => ({ קטגוריה, כמות })));
      console.log(`שירותי חנות שיוסתרו: ${nonProducts.length}`);
      console.log(`נשארים בלי קטגוריה: ${left.length}`);
    }
    if (apply) {
      for (const [c, id] of upd) await client.query(`UPDATE products SET category=$1 WHERE id=$2 AND (category IS NULL OR category = '')`, [c, id]);
      if (nonProducts.length) await client.query(`UPDATE products SET banned = true WHERE id = ANY($1::int[])`, [nonProducts.map(p => p.id)]);
      await client.query('COMMIT');
      console.log(`\nנשמר: ${upd.length} מוצרים קיבלו קטגוריה, ${nonProducts.length} שירותי חנות הוסתרו.`);
    } else {
      await client.query('ROLLBACK');
    }
    ok = true;
    return upd.length;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('\nשגיאה (לא נשמר כלום):', e.message);
    return -1;
  } finally {
    client.release();
  }
}

const n = await run(false, true);
if (n > 0) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question('\nלשמור? (y = כן, כל מקש אחר = לבטל): ')).trim().toLowerCase();
  rl.close();
  if (ans === 'y') {
    let r = await run(true, false);
    if (r < 0) { console.log('מנסה שוב...'); r = await run(true, false); }
  } else console.log('לא נשמר כלום.');
}
await pool.end();
