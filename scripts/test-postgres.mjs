import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import pg from 'pg';
export function validateTestDatabase(value) {
  const url = new URL(value);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/envharbor_test'
  )
    throw new Error('Use a dedicated localhost database named envharbor_test.');
  return value;
}
let directory,
  bindir,
  started = false;
try {
  let connection = process.env.TEST_DATABASE_URL;
  if (connection) validateTestDatabase(connection);
  else {
    bindir = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
    directory = await mkdtemp(join(tmpdir(), 'envharbor-postgres-'));
    const server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    execFileSync(
      join(bindir, 'initdb'),
      ['-D', directory, '-U', 'postgres', '--auth=trust', '--no-locale', '--encoding=UTF8'],
      { stdio: 'ignore' },
    );
    execFileSync(
      join(bindir, 'pg_ctl'),
      [
        '-D',
        directory,
        '-l',
        join(directory, 'server.log'),
        '-o',
        '-h 127.0.0.1 -k ' + directory + ' -p ' + port,
        '-w',
        'start',
      ],
      { stdio: 'ignore' },
    );
    started = true;
    const admin = new pg.Client({
      connectionString: 'postgres://postgres@127.0.0.1:' + port + '/postgres',
    });
    await admin.connect();
    try {
      await admin.query('create database envharbor_test');
    } finally {
      await admin.end();
    }
    connection = 'postgres://postgres@127.0.0.1:' + port + '/envharbor_test';
  }
  const child = spawn(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.postgres.config.ts'],
    { stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: connection } },
  );
  const stop = () => child.kill('SIGTERM');
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    process.exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
  }
} finally {
  if (started)
    execFileSync(join(bindir, 'pg_ctl'), ['-D', directory, '-m', 'immediate', '-w', 'stop'], {
      stdio: 'ignore',
    });
  if (directory && resolve(directory).startsWith(resolve(tmpdir()) + '/envharbor-postgres-'))
    await rm(directory, { recursive: true, force: true });
}
