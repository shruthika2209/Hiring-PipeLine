/**
 * Run once to initialise the database schema.
 * Usage: node src/config/initDb.js
 */
const fs   = require('fs');
const path = require('path');
const { pool } = require('./db');

async function main() {
  const schemaPath = path.resolve(__dirname, '../../../db/schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  console.log('[init] Applying schema…');
  await pool.query(sql);
  console.log('[init] Done.');
  await pool.end();
}

main().catch((err) => {
  console.error('[init] Failed:', err.message);
  process.exit(1);
});
