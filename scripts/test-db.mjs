import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
export async function createTestDatabase() {
  const db = new PGlite();
  for (const file of (await readdir('database/migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(await readFile('database/migrations/' + file, 'utf8'));
  return db;
}
