import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
/** @param {{ through?: string }} options */
export async function createTestDatabase(options = {}) {
  const db = new PGlite();
  for (const file of (await readdir('database/migrations'))
    .filter((f) => f.endsWith('.sql') && (!options.through || f <= options.through))
    .sort())
    await db.exec(await readFile('database/migrations/' + file, 'utf8'));
  return db;
}
