import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../scripts/test-db.mjs';
import type { PGlite } from '@electric-sql/pglite';
let db: PGlite;
const owner = '10000000-0000-4000-8000-000000000001',
  stranger = '10000000-0000-4000-8000-000000000002';
const vault = '20000000-0000-4000-8000-000000000001',
  otherVault = '20000000-0000-4000-8000-000000000002';
const project = '30000000-0000-4000-8000-000000000001',
  service = '40000000-0000-4000-8000-000000000001',
  environment = '50000000-0000-4000-8000-000000000001';
const cipher = { version: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAAAAAAAAAAAAAAAAAAAA==' };
async function session(user: string, aal: string) {
  await db.exec('set local role envharbor_app');
  await db.query("select set_config('app.user_id',$1,true), set_config('app.session_id',$2,true)", [
    user,
    user + '-' + aal,
  ]);
}
async function denied(sql: string, params: unknown[] = []) {
  await db.exec('savepoint denied');
  let rejected = false;
  try {
    await db.query(sql, params);
  } catch {
    rejected = true;
  }
  await db.exec('rollback to savepoint denied');
  expect(rejected).toBe(true);
}
beforeAll(async () => {
  db = await createTestDatabase();
  await db.query(
    `insert into auth_user(id,name,email,"twoFactorEnabled") values($1,'Owner','owner@example.test',true),($2,'Other','other@example.test',true)`,
    [owner, stranger],
  );
  for (const [user, accountId] of [
    [owner, '1001'],
    [stranger, '1002'],
  ]) {
    await db.query(
      `insert into auth_account(id,"accountId","providerId","userId") values($1,$2,'github',$1)`,
      [user, accountId],
    );
    for (const level of ['unverified', 'verified']) {
      await db.query(
        `insert into auth_session(id,token,"userId","expiresAt") values($1,$1,$2,now()+interval '1 day')`,
        [user + '-' + level, user],
      );
      if (level === 'verified')
        await db.query('insert into private.mfa_sessions(session_id) values($1)', [
          user + '-' + level,
        ]);
    }
  }
  await db.query('insert into private.owner_allowlist(github_id) values ($1)', ['1001']);
  for (const [id, ownerId] of [
    [vault, owner],
    [otherVault, stranger],
  ])
    await db.query('insert into public.vaults(id,owner_id,profile) values ($1,$2,$3)', [
      id,
      ownerId,
      { id, formatVersion: 1 },
    ]);
  await db.query('insert into public.projects(id,owner_id,vault_id,name) values ($1,$2,$3,$4)', [
    project,
    owner,
    vault,
    'Project',
  ]);
  await db.query('insert into public.services(id,owner_id,project_id,name) values ($1,$2,$3,$4)', [
    service,
    owner,
    project,
    'API',
  ]);
  await db.query(
    'insert into public.environments(id,owner_id,service_id,name,payload) values ($1,$2,$3,$4,$5)',
    [environment, owner, service, 'Development', cipher],
  );
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.exec('begin');
});
afterEach(async () => {
  await db.exec('rollback');
});
describe('database-enforced access and integrity', () => {
  it('denies anonymous table access', async () => {
    await db.exec('create role anonymous nologin');
    await db.exec('set local role anonymous');
    for (const table of ['vaults', 'projects', 'services', 'environments'])
      await denied('select * from public.' + table);
  });
  it.each([
    [owner, 'unverified'],
    [stranger, 'verified'],
  ])('blocks reads and writes for %s with %s', async (user, aal) => {
    await session(user, aal);
    for (const table of ['vaults', 'projects', 'services', 'environments']) {
      expect((await db.query('select * from public.' + table)).rows).toHaveLength(0);
      expect((await db.query('delete from public.' + table + ' returning id')).rows).toHaveLength(
        0,
      );
    }
    await denied('insert into public.projects(id,owner_id,vault_id,name) values ($1,$2,$3,$4)', [
      crypto.randomUUID(),
      user,
      vault,
      'Attack',
    ]);
    await denied('select public.restore_vault($1,$2)', [
      vault,
      { projects: [], services: [], environments: [] },
    ]);
  });
  it('permits the owner with verified MFA and forbids allowlist changes, reassignment, and cross-owner parents', async () => {
    await session(owner, 'verified');
    expect((await db.query('select * from public.environments')).rows).toHaveLength(1);
    await denied('update private.owner_allowlist set github_id=$1', [stranger]);
    await denied('update public.projects set owner_id=$1 where id=$2', [stranger, project]);
    await denied('insert into public.projects(id,owner_id,vault_id,name) values ($1,$2,$3,$4)', [
      crypto.randomUUID(),
      owner,
      otherVault,
      'Cross owner',
    ]);
  });
  it('rejects stale revisions without overwriting data', async () => {
    await session(owner, 'verified');
    const first = await db.query(
      'update public.environments set payload=$1 where id=$2 and revision=0 returning revision',
      [cipher, environment],
    );
    expect(first.rows).toEqual([{ revision: 1 }]);
    expect(
      (
        await db.query(
          'update public.environments set payload=$1 where id=$2 and revision=0 returning id',
          [cipher, environment],
        )
      ).rows,
    ).toHaveLength(0);
  });
  it('restores atomically and refuses nonempty destinations', async () => {
    await session(owner, 'verified');
    await denied('select public.restore_vault($1,$2)', [
      vault,
      { projects: [], services: [], environments: [] },
    ]);
    await db.query('delete from public.projects where id=$1', [project]);
    const content = {
      projects: [{ id: project, vault_id: vault, name: 'Restored' }],
      services: [{ id: service, project_id: project, name: 'API' }],
      environments: [
        { id: environment, service_id: service, name: 'Restored env', payload: cipher },
      ],
    };
    const invalid = structuredClone(content);
    invalid.environments[0].service_id = crypto.randomUUID();
    await denied('select public.restore_vault($1,$2)', [vault, invalid]);
    expect((await db.query('select * from public.projects')).rows).toHaveLength(0);
    await db.query('select public.restore_vault($1,$2)', [vault, content]);
    expect((await db.query('select name from public.environments')).rows).toEqual([
      { name: 'Restored env' },
    ]);
  });
});
