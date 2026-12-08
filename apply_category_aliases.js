import 'dotenv/config';
import pkg from 'pg';
import readline from 'node:readline/promises';
import { loadScraperConfig, DEFAULT_CATEGORIES } from './scrapers/scraper_utils.js';
const { Pool } = pkg;
if (!process.env.DATABASE_URL) { console.error('חסר DATABASE_URL (בקובץ .env או במשתנה סביבה)'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL?.includes('rlwy.net') ? { rejectUnauthorized: false } : undefined });

// כינויים להוספה (איחוד עם מה שקיים - לא מוחק כלום). קטגוריה שלא קיימת ב-scraper_config נוצרת.
// קטגוריה חדשה נוספת בסוף סדר הבדיקה, לכן "ג'קט סריג" עדיין יזוהה כג'קט.
const PLAN = {
  'ז׳קט': ['גקט', 'גק׳ט', 'גקטים'],
  'וסט': ['אפודה', 'אפודות'],
  'סריג': ['סריג', 'סריגים', 'גולף', 'גולפים'],
  "קפוצ'ון": ['קפוצון', 'קפשון', 'קפושון', 'פוטר', 'פוטרים'],
  'אביזרים': ['גרב', 'גרביים', 'גרבים', 'גומייה', 'גומיית', 'גומיות', 'תיק', 'תיקים'],
};

const client = await pool.connect();
await client.query('BEGIN');
let commit = false;
try {
  console.log('\n=== 1. כינויי קטגוריות שיתווספו ב-scraper_config ===');
  for (const [name, extra] of Object.entries(PLAN)) {
    const r = await client.query(`SELECT id, aliases FROM scraper_config WHERE type='category' AND name=$1`, [name]);
    const exists = r.rows.length > 0;
    const base = exists ? (r.rows[0].aliases || []) : (DEFAULT_CATEGORIES[name] || []);
    const merged = [...new Set([...base, ...extra])];
    const added = merged.filter(a => !base.includes(a));
    console.log(`${exists ? 'עדכון' : 'יצירה'} "${name}": נוספו [${added.join(', ') || 'כלום - כבר קיים'}]`);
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
  console.log(`\n=== 2. מוצרים בלי קטגוריה: ${rows.length} ===`);
  console.log(`יזוהו עכשיו: ${upd.length}`);
  console.table(Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([קטגוריה, כמות]) => ({ קטגוריה, כמות })));
  console.log(`לא שירותי חנות: ${nonProducts.length} (יוסתרו - לא מוצרים):`);
  nonProducts.forEach(p => console.log(`   ${p.store} #${p.id} ${p.title}`));
  console.log(`נשארים בלי קטגוריה: ${left.length}`);
  left.forEach(p => console.log(`   ${p.store} #${p.id} ${p.title}`));

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question('\nלשמור את כל השינויים האלה? (y = כן, כל מקש אחר = לבטל): ')).trim().toLowerCase();
  rl.close();
  if (ans === 'y') {
    for (const [c, id] of upd) await client.query(`UPDATE products SET category=$1 WHERE id=$2 AND (category IS NULL OR category = '')`, [c, id]);
    if (nonProducts.length) await client.query(`UPDATE products SET banned = true WHERE id = ANY($1::int[])`, [nonProducts.map(p => p.id)]);
    commit = true;
  }
} catch (e) {
  console.error('שגיאה, מבטל הכל:', e.message);
} finally {
  await client.query(commit ? 'COMMIT' : 'ROLLBACK');
  client.release();
  await pool.end();
  console.log(commit ? '\nנשמר. התוצאה תופיע באתר תוך כמה דקות (מטמון).' : '\nלא נשמר כלום.');
}
