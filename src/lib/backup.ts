import {
  backupSchema,
  bundleSchema,
  type Backup,
  type Profile,
  type VaultState,
  type Bundle,
} from './models';
import {
  decryptJSON,
  decryptVariables,
  encryptJSON,
  encryptVariables,
  unlockVault,
} from './crypto';

const context = (id: string) => 'envharbor:backup:1:' + id;
export async function createBackup(state: VaultState, key: CryptoKey): Promise<Backup> {
  if (!state.profile) throw new Error('Create a vault first.');
  const bundle = bundleSchema.parse({
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    projects: state.projects,
    services: state.services,
    environments: await Promise.all(
      state.environments.map(async ({ id, service_id, name, payload }) => ({
        id,
        service_id,
        name,
        variables: await decryptVariables(key, state.profile!.id, id, payload),
      })),
    ),
  });
  return {
    format: 'envharbor',
    formatVersion: 1,
    profile: state.profile,
    payload: await encryptJSON(key, bundle, context(state.profile.id)),
  };
}
export async function readBackup(
  text: string,
  credential: string,
  recovery = false,
): Promise<Bundle> {
  if (new TextEncoder().encode(text).length > 10_485_760)
    throw new Error('Backup exceeds the 10 MB limit.');
  const backup = backupSchema.parse(JSON.parse(text));
  const key = await unlockVault(backup.profile, credential, recovery);
  const bundle = bundleSchema.parse(
    await decryptJSON(key, backup.payload, context(backup.profile.id)),
  );
  if (bundle.projects.some((p) => p.vault_id !== backup.profile.id))
    throw new Error('Invalid backup vault.');
  return bundle;
}
export async function prepareRestore(bundle: Bundle, profile: Profile, key: CryptoKey) {
  const checked = bundleSchema.parse(bundle);
  const projectIds = new Map(checked.projects.map((p) => [p.id, crypto.randomUUID()]));
  const serviceIds = new Map(checked.services.map((s) => [s.id, crypto.randomUUID()]));
  return {
    projects: checked.projects.map((p) => ({
      ...p,
      id: projectIds.get(p.id)!,
      vault_id: profile.id,
    })),
    services: checked.services.map((s) => ({
      ...s,
      id: serviceIds.get(s.id)!,
      project_id: projectIds.get(s.project_id)!,
    })),
    environments: await Promise.all(
      checked.environments.map(async (e) => {
        const id = crypto.randomUUID();
        return {
          id,
          service_id: serviceIds.get(e.service_id)!,
          name: e.name,
          revision: 0,
          updated_at: new Date().toISOString(),
          payload: await encryptVariables(key, profile.id, id, e.variables),
        };
      }),
    ),
  };
}
