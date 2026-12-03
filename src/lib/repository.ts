import { api, BackendError, demoMode } from './backend';
import { takeVaultLoad } from './vault-preload';
import type { OrganizationChange } from './ordering';
import { emptyState, vaultStateSchema, type VaultState, type Profile, type Cipher } from './models';

let demoState = emptyState();
const clone = <T>(value: T): T => structuredClone(value);
export class ConflictError extends Error {
  constructor() {
    super(
      'This environment changed in another tab. Reload the latest version before editing again.',
    );
  }
}
async function mutate(body: unknown) {
  try {
    await api('vault', body);
  } catch (error) {
    if (error instanceof BackendError && error.status === 409) throw new ConflictError();
    throw error;
  }
}
export const repository = {
  async load(): Promise<VaultState> {
    return demoMode ? clone(demoState) : vaultStateSchema.parse(await takeVaultLoad());
  },
  async create(profile: Profile) {
    if (!demoMode) return mutate({ action: 'create', profile });
    if (demoState.profile) throw new Error('Vault already exists.');
    demoState.profile = clone(profile);
  },
  async updateProfile(profile: Profile, revision: number) {
    if (!demoMode) return mutate({ action: 'profile', profile, revision });
    if (demoState.vaultRevision !== revision) throw new ConflictError();
    demoState.profile = clone(profile);
    demoState.vaultRevision++;
  },
  async addProject(id: string, vault_id: string, name: string) {
    if (!demoMode) return mutate({ action: 'project', id, vault_id, name });
    demoState.projects.push({ id, vault_id, name });
  },
  async addService(id: string, project_id: string, name: string) {
    if (!demoMode) return mutate({ action: 'service', id, project_id, name });
    demoState.services.push({ id, project_id, name });
  },
  async addEnvironments(rows: { id: string; service_id: string; name: string; payload: Cipher }[]) {
    if (!demoMode) return mutate({ action: 'environments', rows });
    demoState.environments.push(
      ...clone(rows).map((row) => ({ ...row, revision: 0, updated_at: new Date().toISOString() })),
    );
  },
  async rename(table: 'projects' | 'services' | 'environments', id: string, name: string) {
    if (!demoMode) return mutate({ action: 'rename', table, id, name });
    const row = demoState[table].find((row) => row.id === id);
    if (row) {
      row.name = name;
      if ('revision' in row) {
        row.revision++;
        row.updated_at = new Date().toISOString();
      }
    }
  },
  async remove(table: 'projects' | 'services' | 'environments', id: string) {
    if (!demoMode) return mutate({ action: 'remove', table, id });
    const projectIds = table === 'projects' ? [id] : [];
    const serviceIds = demoState.services
      .filter((s) => (table === 'services' ? s.id === id : projectIds.includes(s.project_id)))
      .map((s) => s.id);
    demoState.projects = demoState.projects.filter((p) => !projectIds.includes(p.id));
    demoState.services = demoState.services.filter((s) => !serviceIds.includes(s.id));
    demoState.environments = demoState.environments.filter(
      (e) => !(table === 'environments' && e.id === id) && !serviceIds.includes(e.service_id),
    );
  },
  async saveEnvironment(id: string, revision: number, payload: Cipher) {
    if (!demoMode) return mutate({ action: 'save', id, revision, payload });
    const row = demoState.environments.find((e) => e.id === id);
    if (!row || row.revision !== revision) throw new ConflictError();
    row.payload = clone(payload);
    row.revision++;
    row.updated_at = new Date().toISOString();
  },
  async organizeServices(projectId: string, expected: string[], ids: string[]) {
    if (!demoMode) return mutate({ action: 'organize-services', projectId, expected, ids });
    const current = demoState.services.filter((row) => row.project_id === projectId);
    if (
      !demoState.projects.some((row) => row.id === projectId) ||
      current.length !== expected.length ||
      current.length !== ids.length ||
      new Set(ids).size !== current.length ||
      current.some((row, index) => row.id !== expected[index]) ||
      ids.some((id) => !expected.includes(id))
    )
      throw new ConflictError();
    const ordered = ids.map((id) => current.find((row) => row.id === id)!);
    let index = 0;
    demoState.services = demoState.services.map((row) =>
      row.project_id === projectId ? ordered[index++] : row,
    );
  },
  async organizeProjects(vaultId: string, expected: string[], ids: string[]) {
    if (!demoMode) return mutate({ action: 'organize-projects', vaultId, expected, ids });
    const current = demoState.projects;
    if (
      demoState.profile?.id !== vaultId ||
      current.length !== expected.length ||
      current.length !== ids.length ||
      new Set(ids).size !== current.length ||
      current.some((row, index) => row.id !== expected[index]) ||
      ids.some((id) => !expected.includes(id))
    )
      throw new ConflictError();
    demoState.projects = ids.map((id) => current.find((row) => row.id === id)!);
  },
  async organize(change: OrganizationChange) {
    if (!demoMode) return mutate({ action: 'organize', ...change });
    const current = demoState.environments.filter((row) => row.service_id === change.service_id);
    const expected = new Map(change.expected.map((row) => [row.id, row.revision]));
    if (
      current.length !== change.ids.length ||
      current.length !== change.expected.length ||
      new Set(change.ids).size !== current.length ||
      expected.size !== current.length ||
      current.some((row) => expected.get(row.id) !== row.revision) ||
      change.ids.some((id) => !expected.has(id))
    )
      throw new ConflictError();
    if (
      change.variable &&
      !current.some(
        (row) => row.id === change.variable!.id && row.revision === change.variable!.revision,
      )
    )
      throw new ConflictError();
    const ordered = change.ids.map((id, index) => {
      const original = current.find((row) => row.id === id)!;
      const row = clone(original);
      if (current[index].id !== id || change.variable?.id === id) {
        row.revision++;
        row.updated_at = new Date().toISOString();
      }
      if (change.variable?.id === id) row.payload = clone(change.variable.payload);
      return row;
    });
    let index = 0;
    demoState.environments = demoState.environments.map((row) =>
      row.service_id === change.service_id ? ordered[index++] : row,
    );
  },
  async restore(
    vaultId: string,
    content: Pick<VaultState, 'projects' | 'services' | 'environments'>,
  ) {
    if (!demoMode) return mutate({ action: 'restore', vaultId, content });
    if (demoState.projects.length) throw new Error('Restore requires an empty vault.');
    demoState = { ...demoState, ...clone(content) };
  },
  resetDemo() {
    demoState = emptyState();
  },
};
