import { beforeAll, afterAll, beforeEach, expect, it } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';
import { vaultRequest, type SqlClient } from '../../server/vault';
import { createVault } from '../../src/lib/crypto';
const url = new URL(process.env.TEST_DATABASE_URL ?? 'http://invalid');
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
  url.pathname !== '/envharbor_test'
)
  throw new Error('Dedicated local test database required.');
const admin = new pg.Client({ connectionString: url.href }),
  a = new pg.Client({ connectionString: url.href }),
  b = new pg.Client({ connectionString: url.href });
const owner = 'caffeinawa-owner',
  session = 'verified-session';
const project = '20000000-0000-4000-8000-000000000001',
  otherProject = '20000000-0000-4000-8000-000000000002';
const service = '30000000-0000-4000-8000-000000000001',
  otherService = '30000000-0000-4000-8000-000000000002';
const environment = '40000000-0000-4000-8000-000000000001',
  otherEnvironment = '40000000-0000-4000-8000-000000000002';
const cipher = { version: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAAAAAAAAAAAAAAAAAAAA==' };
let profile: Awaited<ReturnType<typeof createVault>>['profile'], pidB: number;
const client = (db: pg.Client): SqlClient => ({
  async query<T extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    const result = await db.query<T>(sql, values);
    return { rows: result.rows };
  },
});
beforeAll(async () => {
  await Promise.all([admin.connect(), a.connect(), b.connect()]);
  const existing = await admin.query(
    "select count(*)::int as count from information_schema.tables where table_schema='public'",
  );
  if (existing.rows[0].count) throw new Error('Start with an empty envharbor_test database.');
  for (const name of (await readdir('database/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort())
    await admin.query(await readFile('database/migrations/' + name, 'utf8'));
  profile = (await createVault('caffeinawa integration test passphrase')).profile;
  await admin.query(
    'insert into auth_user(id,name,email,"twoFactorEnabled") values($1,$2,$3,true)',
    [owner, 'Caffeinawa Operations', 'operations@caffeinawa.example'],
  );
  await admin.query(
    'insert into auth_account(id,"accountId","providerId","userId") values($1,$2,\'github\',$1)',
    [owner, '111'],
  );
  await admin.query("insert into private.owner_allowlist(github_id) values('111')");
  await admin.query(
    'insert into auth_session(id,token,"userId","expiresAt") values($1,$1,$2,now()+interval \'1 hour\')',
    [session, owner],
  );
  await admin.query('insert into private.mfa_sessions(session_id) values($1)', [session]);
  await a.query('set role envharbor_app');
  await b.query('set role envharbor_app');
  pidB = (await b.query('select pg_backend_pid() as pid')).rows[0].pid;
});
beforeEach(async () => {
  await admin.query('truncate public.vaults cascade');
  await admin.query('update auth_session set "expiresAt"=now()+interval \'1 hour\'');
  await admin.query('insert into vaults(id,owner_id,profile) values($1,$2,$3)', [
    profile.id,
    owner,
    profile,
  ]);
  for (const [id, name] of [
    [project, 'Caffeinawa'],
    [otherProject, 'EM Carpentry'],
  ])
    await admin.query('insert into projects(id,owner_id,vault_id,name) values($1,$2,$3,$4)', [
      id,
      owner,
      profile.id,
      name,
    ]);
  for (const [id, name] of [
    [service, 'Storefront'],
    [otherService, 'Ordering API'],
  ])
    await admin.query('insert into services(id,owner_id,project_id,name) values($1,$2,$3,$4)', [
      id,
      owner,
      project,
      name,
    ]);
  for (const [id, name] of [
    [environment, 'Development'],
    [otherEnvironment, 'Production'],
  ])
    await admin.query(
      'insert into environments(id,owner_id,service_id,name,payload) values($1,$2,$3,$4,$5)',
      [id, owner, service, name, cipher],
    );
});
afterAll(async () => {
  await Promise.allSettled([a.end(), b.end(), admin.end()]);
});
async function contend(first: unknown, second: unknown, writePrefix: string) {
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>((resolve) => {
      entered = resolve;
    }),
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
  let gated = false;
  const firstClient: SqlClient = {
    async query<T extends Record<string, unknown>>(sql: string, values?: unknown[]) {
      const result = await client(a).query<T>(sql, values);
      if (!gated && sql.startsWith(writePrefix)) {
        gated = true;
        entered();
        await gate;
      }
      return result;
    },
  };
  const one = vaultRequest(firstClient, owner, session, first);
  // Attach handlers immediately so deliberately rejected requests never become unhandled.
  const firstResult = one.then(
    (value) => ({ status: 'fulfilled', value }) as const,
    (reason) => ({ status: 'rejected', reason }) as const,
  );
  await Promise.race([
    held,
    one.then(() => {
      throw new Error('Expected a held write');
    }),
  ]);
  const two = vaultRequest(client(b), owner, session, second);
  const secondResult = two.then(
    (value) => ({ status: 'fulfilled', value }) as const,
    (reason) => ({ status: 'rejected', reason }) as const,
  );
  let blocked = false;
  try {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      blocked = (await admin.query('select cardinality(pg_blocking_pids($1))>0 as blocked', [pidB]))
        .rows[0].blocked;
      if (blocked) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } finally {
    release();
  }
  const results = await Promise.all([firstResult, secondResult]);
  expect(blocked).toBe(true);
  expect(results[0].status).toBe('fulfilled');
  return results[1];
}
it('allows one simultaneous ciphertext save and rejects the stale revision', async () => {
  const payload = { ...cipher, data: 'BBBBBBBBBBBBBBBBBBBBBB==' };
  const result = await contend(
    { action: 'save', id: environment, revision: 0, payload },
    { action: 'save', id: environment, revision: 0, payload: cipher },
    'update environments',
  );
  expect(result).toMatchObject({ status: 'rejected', reason: { status: 409 } });
  const row = (
    await admin.query('select revision,payload from environments where id=$1', [environment])
  ).rows[0];
  expect(row.revision).toBe(1);
  expect(row.payload).toEqual(payload);
});
it.each(['projects', 'services', 'environments'] as const)(
  'serializes competing %s organization requests',
  async (kind) => {
    const operation =
      kind === 'projects'
        ? {
            action: 'organize-projects',
            vaultId: profile.id,
            expected: [project, otherProject],
            ids: [otherProject, project],
          }
        : kind === 'services'
          ? {
              action: 'organize-services',
              projectId: project,
              expected: [service, otherService],
              ids: [otherService, service],
            }
          : {
              action: 'organize',
              service_id: service,
              expected: [
                { id: environment, revision: 0 },
                { id: otherEnvironment, revision: 0 },
              ],
              ids: [otherEnvironment, environment],
            };
    const result = await contend(operation, operation, 'update public.' + kind);
    expect(result).toMatchObject({ status: 'rejected', reason: { status: 409 } });
    const rows = (
      await admin.query('select id from ' + kind + ' order by sort_order,created_at,id')
    ).rows.map((row) => row.id);
    expect(rows).toEqual(operation.ids);
  },
);
it('appends a concurrent service insertion after an in-flight service reorder', async () => {
  const id = '30000000-0000-4000-8000-000000000003';
  const result = await contend(
    {
      action: 'organize-services',
      projectId: project,
      expected: [service, otherService],
      ids: [otherService, service],
    },
    { action: 'service', id, project_id: project, name: 'Fulfilment worker' },
    'update public.services',
  );
  expect(result.status).toBe('fulfilled');
  expect(
    (await admin.query('select id from services order by sort_order,created_at,id')).rows.map(
      (row) => row.id,
    ),
  ).toEqual([otherService, service, id]);
});
it('denies an expired owner session through the database policy', async () => {
  await admin.query('update auth_session set "expiresAt"=now()-interval \'1 second\'');
  await expect(
    vaultRequest(client(a), owner, session, {
      action: 'save',
      id: environment,
      revision: 0,
      payload: cipher,
    }),
  ).rejects.toMatchObject({ status: 403 });
  expect(
    (await admin.query('select revision from environments where id=$1', [environment])).rows[0]
      .revision,
  ).toBe(0);
});
