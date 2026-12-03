import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { createTestDatabase } from '../scripts/test-db.mjs';
it('upgrades service order while preserving existing metadata and encrypted rows', async () => {
  const db = await createTestDatabase({ through: '202612030003_workspace_projects.sql' });
  try {
    const owner = 'migration-service-owner',
      vault = '10000000-0000-4000-8000-000000000001';
    await db.query('insert into auth_user(id,name,email) values($1,$1,$2)', [
      owner,
      'projects@example.test',
    ]);
    await db.query('insert into vaults(id,owner_id,profile) values($1,$2,$3)', [
      vault,
      owner,
      { id: vault, formatVersion: 1 },
    ]);
    const project = '20000000-0000-4000-8000-000000000001';
    await db.query("insert into projects(id,owner_id,vault_id,name) values($1,$2,$3,'Project')", [
      project,
      owner,
      vault,
    ]);
    for (const n of [1, 2])
      await db.query(
        'insert into services(id,owner_id,project_id,name,created_at) values($1,$2,$3,$4,$5)',
        [
          '30000000-0000-4000-8000-00000000000' + n,
          owner,
          project,
          'Project ' + n,
          '2026-12-0' + n,
        ],
      );
    const before = (
      await db.query<Record<string, unknown>>('select * from services order by created_at,id')
    ).rows;
    await db.exec(await readFile('database/migrations/202612030004_service_ordering.sql', 'utf8'));
    const after = (
      await db.query<Record<string, unknown>>(
        'select * from services order by sort_order,created_at,id',
      )
    ).rows;
    expect(
      after.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'sort_order')),
      ),
    ).toEqual(before);
    expect(after.map((row) => row.sort_order)).toEqual([0, 1]);
    await db.query("insert into services(id,owner_id,project_id,name) values($1,$2,$3,'New')", [
      '30000000-0000-4000-8000-000000000003',
      owner,
      project,
    ]);
    expect(
      (
        await db.query<{ sort_order: number }>(
          'select sort_order from services order by sort_order',
        )
      ).rows.map((row) => row.sort_order),
    ).toEqual([0, 1, 2]);
  } finally {
    await db.close();
  }
});
