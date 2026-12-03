import type { VaultState } from './models';
import { getPreference, setPreference } from './preference';
export interface WorkspaceSelection {
  projectId: string;
  serviceId: string;
  environmentId: string;
}
const memory = new Map<string, string>();
export function validateWorkspace(state: VaultState, value: unknown): WorkspaceSelection | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<WorkspaceSelection>;
  if (
    typeof item.projectId !== 'string' ||
    typeof item.serviceId !== 'string' ||
    typeof item.environmentId !== 'string'
  )
    return null;
  const project = state.projects.find((project) => project.id === item.projectId);
  if (!project) return null;
  const services = state.services.filter((service) => service.project_id === project.id);
  if (!services.length)
    return !item.serviceId && !item.environmentId
      ? { projectId: item.projectId, serviceId: '', environmentId: '' }
      : null;
  const service = services.find((service) => service.id === item.serviceId);
  if (!service) return null;
  const environments = state.environments.filter(
    (environment) => environment.service_id === service.id,
  );
  if (!environments.length)
    return !item.environmentId
      ? { projectId: item.projectId, serviceId: item.serviceId, environmentId: '' }
      : null;
  if (!environments.some((environment) => environment.id === item.environmentId)) return null;
  return {
    projectId: item.projectId,
    serviceId: item.serviceId,
    environmentId: item.environmentId,
  };
}
function read(state: VaultState, key: string) {
  try {
    return validateWorkspace(state, JSON.parse(getPreference(key) ?? memory.get(key) ?? 'null'));
  } catch {
    return null;
  }
}
export function lastWorkspace(state: VaultState) {
  return state.profile ? read(state, 'envharbor-workspace:' + state.profile.id) : null;
}
export function openWorkspace(
  state: VaultState,
  projectId: string,
  serviceId?: string,
): WorkspaceSelection | null {
  if (!state.profile || !state.projects.some((project) => project.id === projectId)) return null;
  const remembered = read(
    state,
    'envharbor-project-workspace:' + state.profile.id + ':' + projectId,
  );
  if (remembered && (!serviceId || remembered.serviceId === serviceId)) return remembered;
  const service = state.services.find(
    (service) => service.project_id === projectId && (!serviceId || service.id === serviceId),
  );
  if (serviceId && !service) return null;
  const environment = service
    ? state.environments.find((environment) => environment.service_id === service.id)
    : undefined;
  return { projectId, serviceId: service?.id ?? '', environmentId: environment?.id ?? '' };
}
export function rememberWorkspace(state: VaultState, selection: WorkspaceSelection) {
  const checked = validateWorkspace(state, selection);
  if (!state.profile || !checked) return;
  const value = JSON.stringify(checked);
  for (const key of [
    'envharbor-workspace:' + state.profile.id,
    'envharbor-project-workspace:' + state.profile.id + ':' + checked.projectId,
  ]) {
    memory.set(key, value);
    if (getPreference(key) !== value) setPreference(key, value);
  }
}
export async function snapshotFingerprint(state: VaultState): Promise<string> {
  const text = JSON.stringify({
    vault: state.profile?.id,
    revision: state.vaultRevision,
    projects: state.projects.map((project) => [project.id, project.name]),
    services: [...state.services]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((service) => [service.id, service.project_id, service.name]),
    environments: state.environments.map((environment) => [
      environment.id,
      environment.service_id,
      environment.name,
      environment.revision,
    ]),
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join(
    '',
  );
}
