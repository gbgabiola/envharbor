import { ApiError, type SqlClient } from './vault';
import type { OrganizationChange } from '../src/lib/ordering';
export async function lockService(db: SqlClient, id: string) {
  const result = await db.query('select id from public.services where id=$1 for update', [id]);
  if (!result.rows.length)
    throw new ApiError(409, 'This service changed. Reload before organizing.');
}
export async function lockEnvironmentService(db: SqlClient, id: string) {
  const result = await db.query<{ service_id: string }>(
    'select service_id from public.environments where id=$1',
    [id],
  );
  if (!result.rows.length)
    throw new ApiError(409, 'This environment changed. Reload before editing.');
  await lockService(db, result.rows[0].service_id);
}
export async function organizeService(db: SqlClient, change: OrganizationChange) {
  await lockService(db, change.service_id);
  const current = (
    await db.query<{ id: string; revision: number }>(
      'select id,revision from public.environments where service_id=$1 order by sort_order,created_at,id for update',
      [change.service_id],
    )
  ).rows;
  const revisions = new Map(current.map((row) => [row.id, row.revision]));
  const valid =
    current.length === change.expected.length &&
    current.length === change.ids.length &&
    new Set(change.expected.map((row) => row.id)).size === current.length &&
    new Set(change.ids).size === current.length &&
    change.expected.every((row) => revisions.get(row.id) === row.revision) &&
    change.ids.every((id) => revisions.has(id));
  if (!valid) throw new ApiError(409, 'These environments changed. Reload before organizing.');
  if (change.variable) {
    if (revisions.get(change.variable.id) !== change.variable.revision)
      throw new ApiError(409, 'The selected environment changed. Reload before organizing.');
    const saved = await db.query(
      'update public.environments set payload=$1 where id=$2 and service_id=$3 and revision=$4 returning id',
      [
        JSON.stringify(change.variable.payload),
        change.variable.id,
        change.service_id,
        change.variable.revision,
      ],
    );
    if (!saved.rows.length)
      throw new ApiError(409, 'The selected environment changed. Reload before organizing.');
  }
  if (current.some((row, index) => row.id !== change.ids[index])) {
    for (const [position, id] of change.ids.entries())
      await db.query(
        'update public.environments set sort_order=$1 where id=$2 and service_id=$3 and sort_order<>$1',
        [position, id, change.service_id],
      );
  }
}

export async function organizeProjects(
  db: SqlClient,
  vaultId: string,
  expected: string[],
  ids: string[],
) {
  const vault = await db.query('select id from public.vaults where id=$1 for update', [vaultId]);
  if (!vault.rows.length) throw new ApiError(409, 'The vault changed. Reload before organizing.');
  const current = (
    await db.query<{ id: string }>(
      'select id from public.projects where vault_id=$1 order by sort_order,created_at,id for update',
      [vaultId],
    )
  ).rows;
  if (
    current.length !== expected.length ||
    current.length !== ids.length ||
    new Set(ids).size !== current.length ||
    current.some((row, index) => row.id !== expected[index]) ||
    ids.some((id) => !expected.includes(id))
  )
    throw new ApiError(409, 'These projects changed. Reload before organizing.');
  if (current.every((row, index) => row.id === ids[index])) return;
  for (const [position, id] of ids.entries())
    await db.query(
      'update public.projects set sort_order=$1 where id=$2 and vault_id=$3 and sort_order<>$1',
      [position, id, vaultId],
    );
}

export async function organizeServices(
  db: SqlClient,
  projectId: string,
  expected: string[],
  ids: string[],
) {
  const parent = await db.query('select id from public.projects where id=$1 for update', [
    projectId,
  ]);
  if (!parent.rows.length)
    throw new ApiError(409, 'The project changed. Reload before organizing.');
  const current = (
    await db.query<{ id: string }>(
      'select id from public.services where project_id=$1 order by sort_order,created_at,id for update',
      [projectId],
    )
  ).rows;
  if (
    current.length !== expected.length ||
    current.length !== ids.length ||
    new Set(ids).size !== current.length ||
    current.some((row, index) => row.id !== expected[index]) ||
    ids.some((id) => !expected.includes(id))
  )
    throw new ApiError(409, 'These services changed. Reload before organizing.');
  if (current.every((row, index) => row.id === ids[index])) return;
  for (const [position, id] of ids.entries())
    await db.query(
      'update public.services set sort_order=$1 where id=$2 and project_id=$3 and sort_order<>$1',
      [position, id, projectId],
    );
}
