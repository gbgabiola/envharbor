import { supabase, demoMode } from './supabase';
import { emptyState, vaultStateSchema, type VaultState, type Profile, type Cipher } from './models';
import type { Json } from './database.types';

let demoState = emptyState();
const clone = <T>(value: T): T => structuredClone(value);
function client() {
  if (!supabase) throw new Error('Connect Supabase before using the vault.');
  return supabase;
}
async function owner() {
  const { data, error } = await client().auth.getUser();
  if (error || !data.user) throw new Error('Sign in again.');
  return data.user.id;
}
function check(error: unknown) {
  if (error)
    throw new Error(
      'The operation could not be completed. Check your connection and access, then retry.',
    );
}
export class ConflictError extends Error {
  constructor() {
    super(
      'This environment changed in another tab. Reload the latest version before editing again.',
    );
  }
}
export const repository = {
  async load(): Promise<VaultState> {
    if (demoMode) return clone(demoState);
    const result = await client().rpc('vault_snapshot');
    check(result.error);
    return vaultStateSchema.parse(result.data);
  },
  async create(profile: Profile) {
    if (demoMode) {
      if (demoState.profile) throw new Error('Vault already exists.');
      demoState.profile = clone(profile);
      return;
    }
    check(
      (
        await client()
          .from('vaults')
          .insert({ id: profile.id, owner_id: await owner(), profile: profile as unknown as Json })
      ).error,
    );
  },
  async updateProfile(profile: Profile, revision: number) {
    if (demoMode) {
      if (demoState.vaultRevision !== revision) throw new ConflictError();
      demoState.profile = clone(profile);
      demoState.vaultRevision++;
      return;
    }
    const result = await client()
      .from('vaults')
      .update({ profile: profile as unknown as Json })
      .eq('id', profile.id)
      .eq('revision', revision)
      .select('id');
    check(result.error);
    if (!result.data?.length) throw new ConflictError();
  },
  async addProject(id: string, vault_id: string, name: string) {
    if (demoMode) {
      demoState.projects.push({ id, vault_id, name });
      return;
    }
    check(
      (
        await client()
          .from('projects')
          .insert({ id, vault_id, name, owner_id: await owner() })
      ).error,
    );
  },
  async addService(id: string, project_id: string, name: string) {
    if (demoMode) {
      demoState.services.push({ id, project_id, name });
      return;
    }
    check(
      (
        await client()
          .from('services')
          .insert({ id, project_id, name, owner_id: await owner() })
      ).error,
    );
  },
  async addEnvironments(rows: { id: string; service_id: string; name: string; payload: Cipher }[]) {
    if (demoMode) {
      demoState.environments.push(
        ...rows.map((row) => ({
          ...clone(row),
          revision: 0,
          updated_at: new Date().toISOString(),
        })),
      );
      return;
    }
    const owner_id = await owner();
    check(
      (
        await client()
          .from('environments')
          .insert(
            rows.map((row) => ({ ...row, payload: row.payload as unknown as Json, owner_id })),
          )
      ).error,
    );
  },
  async rename(table: 'projects' | 'services' | 'environments', id: string, name: string) {
    if (demoMode) {
      const row = demoState[table].find((row) => row.id === id);
      if (row) row.name = name;
      return;
    }
    const result = await client().from(table).update({ name }).eq('id', id).select('id');
    check(result.error);
    if (!result.data?.length) throw new Error('Item no longer exists.');
  },
  async remove(table: 'projects' | 'services' | 'environments', id: string) {
    if (demoMode) {
      const projectIds = table === 'projects' ? [id] : [];
      const serviceIds = demoState.services
        .filter((s) => (table === 'services' ? s.id === id : projectIds.includes(s.project_id)))
        .map((s) => s.id);
      demoState.projects = demoState.projects.filter((p) => !projectIds.includes(p.id));
      demoState.services = demoState.services.filter((s) => !serviceIds.includes(s.id));
      demoState.environments = demoState.environments.filter(
        (e) => !(table === 'environments' && e.id === id) && !serviceIds.includes(e.service_id),
      );
      return;
    }
    const result = await client().from(table).delete().eq('id', id).select('id');
    check(result.error);
    if (!result.data?.length) throw new Error('Item no longer exists.');
  },
  async saveEnvironment(id: string, revision: number, payload: Cipher) {
    if (demoMode) {
      const row = demoState.environments.find((e) => e.id === id);
      if (!row || row.revision !== revision) throw new ConflictError();
      row.payload = clone(payload);
      row.revision++;
      row.updated_at = new Date().toISOString();
      return;
    }
    const result = await client()
      .from('environments')
      .update({ payload: payload as unknown as Json })
      .eq('id', id)
      .eq('revision', revision)
      .select('id');
    check(result.error);
    if (!result.data?.length) throw new ConflictError();
  },
  async restore(
    vaultId: string,
    content: Pick<VaultState, 'projects' | 'services' | 'environments'>,
  ) {
    if (demoMode) {
      if (demoState.projects.length) throw new Error('Restore requires an empty vault.');
      demoState = { ...demoState, ...clone(content) };
      return;
    }
    check(
      (
        await client().rpc('restore_vault', {
          target_vault: vaultId,
          content: content as unknown as Json,
        })
      ).error,
    );
  },
  resetDemo() {
    demoState = emptyState();
  },
};
