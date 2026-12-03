import {
  organizeService,
  organizeProjects,
  organizeServices,
  lockService,
  lockEnvironmentService,
} from './organization';
import { z } from 'zod';
import {
  cipherSchema,
  profileSchema,
  projectSchema,
  serviceSchema,
  environmentSchema,
} from '../src/lib/models';

const id = z.uuid();
const name = z.string().trim().min(1).max(100);
const table = z.enum(['projects', 'services', 'environments']);
const revision = z.number().int().nonnegative();
export const operationSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('organize-services'),
      projectId: id,
      expected: z.array(id).min(1).max(5000),
      ids: z.array(id).min(1).max(5000),
    })
    .strict(),
  z
    .object({
      action: z.literal('organize-projects'),
      vaultId: id,
      expected: z.array(id).min(1).max(1000),
      ids: z.array(id).min(1).max(1000),
    })
    .strict(),
  z.object({ action: z.literal('create'), profile: profileSchema }).strict(),
  z.object({ action: z.literal('profile'), profile: profileSchema, revision }).strict(),
  z.object({ action: z.literal('project'), id, vault_id: id, name }).strict(),
  z.object({ action: z.literal('service'), id, project_id: id, name }).strict(),
  z
    .object({
      action: z.literal('environments'),
      rows: z
        .array(environmentSchema.omit({ revision: true, updated_at: true }))
        .min(1)
        .max(100),
    })
    .strict(),
  z.object({ action: z.literal('rename'), table, id, name }).strict(),
  z.object({ action: z.literal('remove'), table, id }).strict(),
  z.object({ action: z.literal('save'), id, revision, payload: cipherSchema }).strict(),
  z
    .object({
      action: z.literal('organize'),
      service_id: id,
      expected: z.array(z.object({ id, revision }).strict()).min(1).max(10000),
      ids: z.array(id).min(1).max(10000),
      variable: z.object({ id, revision, payload: cipherSchema }).strict().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('restore'),
      vaultId: id,
      content: z
        .object({
          projects: z.array(projectSchema).max(1000),
          services: z.array(serviceSchema).max(5000),
          environments: z.array(environmentSchema).max(10000),
        })
        .strict(),
    })
    .strict(),
]);
export interface SqlClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function isOwner(db: SqlClient, userId: string) {
  const result = await db.query(
    'select 1 from auth_account a join private.owner_allowlist o on o.github_id = a."accountId" where a."userId"=$1 and a."providerId"=\'github\'',
    [userId],
  );
  return result.rows.length > 0;
}
export async function hasMfa(db: SqlClient, userId: string, sessionId: string) {
  const result = await db.query(
    'select 1 from private.mfa_sessions m join auth_session s on s.id=m.session_id join auth_user u on u.id=s."userId" where m.session_id=$1 and s."userId"=$2 and s."expiresAt">now() and u."twoFactorEnabled"=true',
    [sessionId, userId],
  );
  return result.rows.length > 0;
}
export async function vaultRequest(
  db: SqlClient,
  userId: string,
  sessionId: string,
  input?: unknown,
) {
  await db.query('begin');
  try {
    await db.query(
      "select set_config('app.user_id',$1,true), set_config('app.session_id',$2,true)",
      [userId, sessionId],
    );
    const access = await db.query<{ allowed: boolean }>('select public.vault_access() as allowed');
    if (!access.rows[0]?.allowed)
      throw new ApiError(403, 'Verify owner access and MFA before opening the vault.');
    let result: unknown = null;
    if (input === undefined) {
      result = (await db.query<{ state: unknown }>('select public.vault_snapshot() as state'))
        .rows[0].state;
    } else {
      const op = operationSchema.parse(input);
      let rows: Record<string, unknown>[] | undefined;
      switch (op.action) {
        case 'create':
          await db.query('insert into vaults(id,owner_id,profile) values($1,$2,$3)', [
            op.profile.id,
            userId,
            JSON.stringify(op.profile),
          ]);
          break;
        case 'profile':
          rows = (
            await db.query(
              'update vaults set profile=$1 where id=$2 and revision=$3 returning id',
              [JSON.stringify(op.profile), op.profile.id, op.revision],
            )
          ).rows;
          break;
        case 'project':
          await db.query('insert into projects(id,owner_id,vault_id,name) values($1,$2,$3,$4)', [
            op.id,
            userId,
            op.vault_id,
            op.name,
          ]);
          break;
        case 'service':
          await db.query('insert into services(id,owner_id,project_id,name) values($1,$2,$3,$4)', [
            op.id,
            userId,
            op.project_id,
            op.name,
          ]);
          break;
        case 'environments':
          for (const serviceId of [...new Set(op.rows.map((row) => row.service_id))].sort())
            await lockService(db, serviceId);
          for (const row of op.rows)
            await db.query(
              'insert into environments(id,owner_id,service_id,name,payload,sort_order) values($1,$2,$3,$4,$5,(select coalesce(max(sort_order)+1,0) from environments where service_id=$3))',
              [row.id, userId, row.service_id, row.name, JSON.stringify(row.payload)],
            );
          break;
        case 'rename':
          if (op.table === 'environments') await lockEnvironmentService(db, op.id);
          rows = (
            await db.query('update ' + op.table + ' set name=$1 where id=$2 returning id', [
              op.name,
              op.id,
            ])
          ).rows;
          break;
        case 'remove':
          if (op.table === 'environments') await lockEnvironmentService(db, op.id);
          rows = (await db.query('delete from ' + op.table + ' where id=$1 returning id', [op.id]))
            .rows;
          break;
        case 'save':
          rows = (
            await db.query(
              'update environments set payload=$1 where id=$2 and revision=$3 returning id',
              [JSON.stringify(op.payload), op.id, op.revision],
            )
          ).rows;
          break;
        case 'organize-services':
          await organizeServices(db, op.projectId, op.expected, op.ids);
          break;
        case 'organize-projects':
          await organizeProjects(db, op.vaultId, op.expected, op.ids);
          break;
        case 'organize':
          await organizeService(db, op);
          break;
        case 'restore':
          await db.query('select public.restore_vault($1,$2)', [
            op.vaultId,
            JSON.stringify(op.content),
          ]);
          break;
      }
      if (rows && !rows.length)
        throw new ApiError(409, 'This item changed. Reload before editing again.');
    }
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}
