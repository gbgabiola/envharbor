import { beforeAll, afterAll, beforeEach, afterEach, expect, it } from 'vitest';
import { createTestDatabase } from '../scripts/test-db.mjs';
import type { PGlite } from '@electric-sql/pglite';
import { vaultRequest, type SqlClient } from '../server/vault';
let db: PGlite;
const owner = 'order-owner',
  stranger = 'order-stranger';
const vault = '10000000-0000-4000-8000-000000000001',
  project = '20000000-0000-4000-8000-000000000001';
const service = '30000000-0000-4000-8000-000000000001',
  otherService = '30000000-0000-4000-8000-000000000002';
const dev = '40000000-0000-4000-8000-000000000001',
  stage = '40000000-0000-4000-8000-000000000002',
  foreign = '40000000-0000-4000-8000-000000000003';
const cipher = { version: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAAAAAAAAAAAAAAAAAAAA==' };
const changed = { ...cipher, data: 'BBBBBBBBBBBBBBBBBBBBBB==' };
const expected = [
  { id: dev, revision: 0 },
  { id: stage, revision: 0 },
];
const client: SqlClient = {
  async query<T extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    const translated =
      sql === 'begin'
        ? 'savepoint operation'
        : sql === 'commit'
          ? 'release savepoint operation'
          : sql === 'rollback'
            ? 'rollback to savepoint operation'
            : sql;
    return db.query<T>(translated, values);
  },
};
async function actor(user = owner, level = 'verified') {
  await db.exec('set local role envharbor_app');
  await db.query("select set_config('app.user_id',$1,true),set_config('app.session_id',$2,true)", [
    user,
    user + '-' + level,
  ]);
}
async function snapshot() {
  return (
    await db.query<{
      state: {
        environments: { id: string; service_id: string; payload: unknown; revision: number }[];
      };
    }>('select public.vault_snapshot() as state')
  ).rows[0].state.environments;
}
function organize(extra: Record<string, unknown> = {}) {
  return vaultRequest(client, owner, owner + '-verified', {
    action: 'organize',
    service_id: service,
    expected,
    ids: [stage, dev],
    ...extra,
  });
}
beforeAll(async () => {
  db = await createTestDatabase();
  for (const [user, github] of [
    [owner, '111'],
    [stranger, '222'],
  ]) {
    await db.query(
      'insert into auth_user(id,name,email,"twoFactorEnabled") values($1,$1,$2,true)',
      [user, user + '@example.test'],
    );
    await db.query(
      'insert into auth_account(id,"accountId","providerId","userId") values($1,$2,\'github\',$1)',
      [user, github],
    );
    for (const level of ['verified', 'unverified']) {
      await db.query(
        'insert into auth_session(id,token,"userId","expiresAt") values($1,$1,$2,now()+interval \'1 day\')',
        [user + '-' + level, user],
      );
      if (level === 'verified')
        await db.query('insert into private.mfa_sessions(session_id) values($1)', [
          user + '-' + level,
        ]);
    }
  }
  await db.query("insert into private.owner_allowlist(github_id) values('111')");
  await db.query('insert into vaults(id,owner_id,profile) values($1,$2,$3)', [
    vault,
    owner,
    { id: vault, formatVersion: 1 },
  ]);
  await db.query("insert into projects(id,owner_id,vault_id,name) values($1,$2,$3,'Project')", [
    project,
    owner,
    vault,
  ]);
  for (const id of [service, otherService])
    await db.query('insert into services(id,owner_id,project_id,name) values($1,$2,$3,$4)', [
      id,
      owner,
      project,
      'API ' + id,
    ]);
  for (const [id, parent, name, position] of [
    [dev, service, 'Development', 0],
    [stage, service, 'Staging', 1],
    [foreign, otherService, 'Other', 0],
  ])
    await db.query(
      'insert into environments(id,owner_id,service_id,name,payload,sort_order) values($1,$2,$3,$4,$5,$6)',
      [id, owner, parent, name, cipher, position],
    );
});
afterAll(async () => db.close());
beforeEach(async () => {
  await db.exec('begin');
  await actor();
});
afterEach(async () => {
  await db.exec('rollback');
});
it('atomically saves tab order and ciphertext without changing the snapshot format', async () => {
  await organize({ variable: { id: dev, revision: 0, payload: changed } });
  const rows = await snapshot();
  expect(rows.filter((row) => row.service_id === service).map((row) => row.id)).toEqual([
    stage,
    dev,
  ]);
  expect(rows.find((row) => row.id === dev)!.payload).toEqual(changed);
  expect(rows.find((row) => row.id === foreign)!.payload).toEqual(cipher);
  expect(rows.every((row) => !('sort_order' in row))).toBe(true);
});
it('rejects stale revisions without partially changing order or ciphertext', async () => {
  await db.query('update environments set payload=$1 where id=$2', [JSON.stringify(changed), dev]);
  await expect(
    organize({ variable: { id: dev, revision: 0, payload: cipher } }),
  ).rejects.toMatchObject({ status: 409 });
  const rows = await snapshot();
  expect(rows.filter((row) => row.service_id === service).map((row) => row.id)).toEqual([
    dev,
    stage,
  ]);
  expect(rows.find((row) => row.id === dev)!.payload).toEqual(changed);
});
it('rejects duplicate, incomplete, and cross-service IDs', async () => {
  for (const ids of [[dev, dev], [dev], [dev, foreign]])
    await expect(organize({ ids })).rejects.toMatchObject({ status: 409 });
  expect(
    (await snapshot()).filter((row) => row.service_id === service).map((row) => row.id),
  ).toEqual([dev, stage]);
});
it('denies a non-owner or an owner without MFA through the same operation', async () => {
  for (const [user, level] of [
    [stranger, 'verified'],
    [owner, 'unverified'],
  ]) {
    await expect(
      vaultRequest(client, user, user + '-' + level, {
        action: 'organize',
        service_id: service,
        expected,
        ids: [stage, dev],
      }),
    ).rejects.toMatchObject({ status: 403 });
  }
});
it('rolls back a ciphertext update if an order update fails', async () => {
  await db.exec('reset role');
  await db.exec(
    "alter table environments add constraint synthetic_order_failure check(not(id='" +
      stage +
      "'::uuid and sort_order=0))",
  );
  await actor();
  await expect(
    organize({ variable: { id: dev, revision: 0, payload: changed } }),
  ).rejects.toThrow();
  expect((await snapshot()).find((row) => row.id === dev)!.payload).toEqual(cipher);
  expect(
    (await snapshot()).filter((row) => row.service_id === service).map((row) => row.id),
  ).toEqual([dev, stage]);
});
it('does not change revisions for an unchanged order', async () => {
  await organize({ ids: [dev, stage] });
  expect(
    (await snapshot()).filter((row) => row.service_id === service).map((row) => row.revision),
  ).toEqual([0, 0]);
});
it('appends new environments after the saved order', async () => {
  await organize();
  const id = '40000000-0000-4000-8000-000000000004';
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'environments',
    rows: [{ id, service_id: service, name: 'Aardvark', payload: cipher }],
  });
  expect(
    (await snapshot()).filter((row) => row.service_id === service).map((row) => row.id),
  ).toEqual([stage, dev, id]);
});
it('restores environment order from a format-one backup array', async () => {
  await db.query('delete from projects where id=$1', [project]);
  const content = {
    projects: [{ id: project, vault_id: vault, name: 'Restored' }],
    services: [{ id: service, project_id: project, name: 'API' }],
    environments: [
      {
        id: stage,
        service_id: service,
        name: 'Zebra',
        payload: cipher,
        revision: 0,
        updated_at: new Date().toISOString(),
      },
      {
        id: dev,
        service_id: service,
        name: 'Alpha',
        payload: cipher,
        revision: 0,
        updated_at: new Date().toISOString(),
      },
    ],
  };
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'restore',
    vaultId: vault,
    content,
  });
  expect((await snapshot()).map((row) => row.id)).toEqual([stage, dev]);
});

const projectTwo = '20000000-0000-4000-8000-000000000002';
async function projectIds() {
  return (
    await db.query<{ state: { projects: { id: string }[] } }>(
      'select public.vault_snapshot() as state',
    )
  ).rows[0].state.projects.map((row) => row.id);
}
async function secondProject() {
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'project',
    id: projectTwo,
    vault_id: vault,
    name: 'Second',
  });
}
function orderProjects(expected: string[], ids: string[], user = owner, level = 'verified') {
  return vaultRequest(client, user, user + '-' + level, {
    action: 'organize-projects',
    vaultId: vault,
    expected,
    ids,
  });
}
it('saves project order without changing encrypted collections and appends old-client inserts', async () => {
  await secondProject();
  const before = await snapshot();
  await orderProjects([project, projectTwo], [projectTwo, project]);
  expect(await projectIds()).toEqual([projectTwo, project]);
  expect(await snapshot()).toEqual(before);
  const third = '20000000-0000-4000-8000-000000000003';
  await db.query("insert into projects(id,owner_id,vault_id,name) values($1,$2,$3,'Third')", [
    third,
    owner,
    vault,
  ]);
  expect(await projectIds()).toEqual([projectTwo, project, third]);
});
it('rejects stale project order, incomplete membership, duplicates and foreign projects atomically', async () => {
  await secondProject();
  for (const [expected, ids] of [
    [
      [projectTwo, project],
      [project, projectTwo],
    ],
    [[project], [project]],
    [
      [project, projectTwo],
      [project, project],
    ],
    [
      [project, projectTwo],
      [project, foreign],
    ],
  ])
    await expect(orderProjects(expected, ids)).rejects.toMatchObject({ status: 409 });
  expect(await projectIds()).toEqual([project, projectTwo]);
  await orderProjects([project, projectTwo], [projectTwo, project]);
  await expect(orderProjects([project, projectTwo], [projectTwo, project])).rejects.toMatchObject({
    status: 409,
  });
});
it('requires owner access and MFA for direct project organization requests', async () => {
  await secondProject();
  for (const [user, level] of [
    [stranger, 'verified'],
    [owner, 'unverified'],
  ])
    await expect(
      orderProjects([project, projectTwo], [projectTwo, project], user, level),
    ).rejects.toMatchObject({ status: 403 });
  await actor();
  expect(await projectIds()).toEqual([project, projectTwo]);
});
it('restores project array order without changing the backup contract', async () => {
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'remove',
    table: 'projects',
    id: project,
  });
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'restore',
    vaultId: vault,
    content: {
      projects: [
        { id: projectTwo, vault_id: vault, name: 'Second' },
        { id: project, vault_id: vault, name: 'First' },
      ],
      services: [],
      environments: [],
    },
  });
  expect(await projectIds()).toEqual([projectTwo, project]);
});

async function serviceIds() {
  return (
    await db.query<{ state: { services: { id: string; project_id: string }[] } }>(
      'select public.vault_snapshot() as state',
    )
  ).rows[0].state.services
    .filter((row) => row.project_id === project)
    .map((row) => row.id);
}
function orderServices(expected: string[], ids: string[], user = owner, level = 'verified') {
  return vaultRequest(client, user, user + '-' + level, {
    action: 'organize-services',
    projectId: project,
    expected,
    ids,
  });
}
it('orders services within their project and appends old-client service inserts without changing ciphertext', async () => {
  const before = await snapshot();
  await orderServices([service, otherService], [otherService, service]);
  expect(await serviceIds()).toEqual([otherService, service]);
  expect(await snapshot()).toEqual(before);
  const third = '30000000-0000-4000-8000-000000000003';
  await db.query("insert into services(id,owner_id,project_id,name) values($1,$2,$3,'Third')", [
    third,
    owner,
    project,
  ]);
  expect(await serviceIds()).toEqual([otherService, service, third]);
});
it('rejects stale, incomplete and duplicate service orders without partial changes', async () => {
  for (const [expected, ids] of [
    [
      [otherService, service],
      [service, otherService],
    ],
    [[service], [service]],
    [
      [service, otherService],
      [service, service],
    ],
  ])
    await expect(orderServices(expected, ids)).rejects.toMatchObject({ status: 409 });
  expect(await serviceIds()).toEqual([service, otherService]);
  await orderServices([service, otherService], [otherService, service]);
  await expect(
    orderServices([service, otherService], [otherService, service]),
  ).rejects.toMatchObject({ status: 409 });
});
it('rejects services from another project and owner sessions without verified MFA', async () => {
  await secondProject();
  const foreignService = '30000000-0000-4000-8000-000000000009';
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'service',
    id: foreignService,
    project_id: projectTwo,
    name: 'Foreign',
  });
  await expect(
    orderServices([service, otherService], [service, foreignService]),
  ).rejects.toMatchObject({ status: 409 });
  for (const [user, level] of [
    [stranger, 'verified'],
    [owner, 'unverified'],
  ])
    await expect(
      orderServices([service, otherService], [otherService, service], user, level),
    ).rejects.toMatchObject({ status: 403 });
  await actor();
  expect(await serviceIds()).toEqual([service, otherService]);
});
it('rolls back the whole service order if a later write fails', async () => {
  let updates = 0;
  const failing: SqlClient = {
    async query<T extends Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (sql.startsWith('update public.services') && ++updates === 2)
        throw new Error('Synthetic write failure');
      return client.query<T>(sql, values);
    },
  };
  await expect(
    vaultRequest(failing, owner, owner + '-verified', {
      action: 'organize-services',
      projectId: project,
      expected: [service, otherService],
      ids: [otherService, service],
    }),
  ).rejects.toThrow('Synthetic write failure');
  expect(await serviceIds()).toEqual([service, otherService]);
});
it('restores the service array order from existing backup format data', async () => {
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'remove',
    table: 'projects',
    id: project,
  });
  await vaultRequest(client, owner, owner + '-verified', {
    action: 'restore',
    vaultId: vault,
    content: {
      projects: [{ id: project, vault_id: vault, name: 'Project' }],
      services: [
        { id: otherService, project_id: project, name: 'Second' },
        { id: service, project_id: project, name: 'First' },
      ],
      environments: [],
    },
  });
  expect(await serviceIds()).toEqual([otherService, service]);
});
