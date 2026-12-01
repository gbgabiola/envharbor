import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Pool, neonConfig } from '@neondatabase/serverless';
import WebSocket from 'ws';
neonConfig.webSocketConstructor = WebSocket;
if (!process.env.DATABASE_ADMIN_URL)
  throw new Error('Set DATABASE_ADMIN_URL to the direct owner connection string.');
const pool = new Pool({ connectionString: process.env.DATABASE_ADMIN_URL });
const db = await pool.connect();
try {
  await db.query('begin');
  await db.query('select pg_advisory_xact_lock(19127641)');
  await db.query('create schema if not exists private');
  await db.query(
    'create table if not exists private.schema_migrations(name text primary key, checksum text not null, applied_at timestamptz not null default now())',
  );
  for (const name of (await readdir('database/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    const sql = await readFile('database/migrations/' + name, 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const prior = await db.query('select checksum from private.schema_migrations where name=$1', [
      name,
    ]);
    if (prior.rows.length) {
      if (prior.rows[0].checksum !== checksum)
        throw new Error('Applied migration changed: ' + name);
      continue;
    }
    await db.query(sql);
    await db.query('insert into private.schema_migrations(name,checksum) values($1,$2)', [
      name,
      checksum,
    ]);
    console.log('Applied ' + name);
  }
  const githubId = process.env.OWNER_GITHUB_ID;
  if (githubId) {
    if (!/^[1-9][0-9]+$/.test(githubId))
      throw new Error('OWNER_GITHUB_ID must be a numeric GitHub account ID.');
    await db.query(
      'insert into private.owner_allowlist(github_id) values($1) on conflict(singleton) do update set github_id=excluded.github_id',
      [githubId],
    );
  }
  await db.query('commit');
} catch (error) {
  await db.query('rollback');
  throw error;
} finally {
  db.release();
  await pool.end();
}
