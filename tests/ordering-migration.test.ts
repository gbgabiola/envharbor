import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { createTestDatabase } from '../scripts/test-db.mjs';
it('upgrades existing encrypted environments into the canonical default order without changing their payloads', async () => {
  const db = await createTestDatabase({ through: '202612020002_vault.sql' });
  try {
    const owner = 'migration-owner',
      vault = '10000000-0000-4000-8000-000000000001',
      project = '20000000-0000-4000-8000-000000000001',
      service = '30000000-0000-4000-8000-000000000001';
    await db.query('insert into auth_user(id,name,email) values($1,$1,$2)', [
      owner,
      'migration@example.test',
    ]);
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
    await db.query("insert into services(id,owner_id,project_id,name) values($1,$2,$3,'API')", [
      service,
      owner,
      project,
    ]);
    const cipher = { version: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAAAAAAAAAAAAAAAAAAAA==' };
    for (const [index, name] of ['Production', 'QA', 'Development', 'Staging'].entries())
      await db.query(
        'insert into environments(id,owner_id,service_id,name,payload) values($1,$2,$3,$4,$5)',
        ['40000000-0000-4000-8000-00000000000' + index, owner, service, name, cipher],
      );
    await db.exec(await readFile('database/migrations/202612030001_ordering.sql', 'utf8'));
    const rows = (
      await db.query<{ name: string; sort_order: number; payload: unknown; service_id: string }>(
        'select name,sort_order,payload,service_id from environments order by sort_order',
      )
    ).rows;
    expect(rows.map((row) => row.name)).toEqual(['Development', 'Staging', 'Production', 'QA']);
    expect(rows.map((row) => row.sort_order)).toEqual([0, 1, 2, 3]);
    for (const row of rows) {
      expect(row.payload).toEqual(cipher);
      expect(row.service_id).toBe(service);
    }
    await db.exec(await readFile('database/migrations/202612030002_ordering_insert.sql', 'utf8'));
    const appended = '40000000-0000-4000-8000-000000000009';
    await db.query(
      'insert into environments(id,owner_id,service_id,name,payload) values($1,$2,$3,$4,$5)',
      [appended, owner, service, 'Preview', cipher],
    );
    expect(
      (
        await db.query<{ sort_order: number }>('select sort_order from environments where id=$1', [
          appended,
        ])
      ).rows[0].sort_order,
    ).toBe(4);
  } finally {
    await db.close();
  }
});
