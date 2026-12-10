import 'dotenv/config';
import pkg from 'pg';
import readline from 'node:readline/promises';
import { loadScraperConfig } from './scrapers/scraper_utils.js';
const { Pool } = pkg;
if (!process.env.DATABASE_URL) { console.error('חסר DATABASE_URL'); process.exit(1); }
const pool = globalThis.__FAKE_POOL__ || new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes('rlwy.net') ? { rejectUnauthorized: false } : undefined });
pool.on?.('error', e => console.error('אזהרת חיבור:', e.message));

// מוצרים שסווגו "סריג" אבל הכותרת שלהם מזוהה היום כסוג בגד אחר -> מעבירים לקטגוריה הנכונה
async function run(apply) {
  const client = await pool.connect();
  client.on?.('error', () => {});
  try {
    const { detectCategory } = await loadScraperConfig(client);
    const rows = (await client.query(`SELECT id, store, title FROM products WHERE category = 'סריג' AND (banned IS NOT TRUE)`)).rows;
    const changes = [];
    for (const p of rows) { const c = detectCategory(p.title); if (c && c !== 'סריג') changes.push({ ...p, to: c }); }
    if (!apply) {
      console.log(`מוצרים בסריג: ${rows.length} | יועברו לקטגוריה אחרת: ${changes.length}`);
      changes.forEach(c => console.log(`  ${c.store.padEnd(8)} #${c.id}  ${c.title}   ->  ${c.to}`));
      return changes.length;
    }
    await client.query('BEGIN');
    for (const c of changes) await client.query(`UPDATE products SET category=$1 WHERE id=$2 AND category='סריג'`, [c.to, c.id]);
    await client.query('COMMIT');
    console.log(`\nנשמר: ${changes.length} מוצרים הועברו.`);
    return changes.length;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('\nשגיאה (לא נשמר כלום):', e.message);
    return -1;
  } finally { client.release(); }
}

const n = await run(false);
if (n > 0) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question('\nלשמור? (y = כן, כל מקש אחר = לבטל): ')).trim().toLowerCase();
  rl.close();
  if (ans === 'y') { let r = await run(true); if (r < 0) { console.log('מנסה שוב...'); await run(true); } }
  else console.log('לא נשמר כלום.');
}
await pool.end();
