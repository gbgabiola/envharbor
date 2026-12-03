// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { emptyState, type VaultState } from '../src/lib/models';
import {
  lastWorkspace,
  openWorkspace,
  rememberWorkspace,
  validateWorkspace,
  snapshotFingerprint,
} from '../src/lib/workspace';
let state: VaultState;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
  state = {
    ...emptyState(),
    profile: { id: crypto.randomUUID() } as VaultState['profile'],
    projects: [
      { id: 'p', vault_id: 'v', name: 'One' },
      { id: 'q', vault_id: 'v', name: 'Two' },
    ],
    services: [{ id: 's', project_id: 'p', name: 'API' }],
    environments: [
      {
        id: 'e',
        service_id: 's',
        name: 'Development',
        revision: 0,
        payload: {} as never,
        updated_at: '',
      },
      {
        id: 'f',
        service_id: 's',
        name: 'Production',
        revision: 0,
        payload: {} as never,
        updated_at: '',
      },
    ],
  };
});
it('restores only valid parent chains and stores identifiers without names or secrets', () => {
  expect(lastWorkspace(state)).toBeNull();
  rememberWorkspace(state, { projectId: 'p', serviceId: 's', environmentId: 'f' });
  expect(lastWorkspace(state)?.environmentId).toBe('f');
  expect(openWorkspace(state, 'p')?.environmentId).toBe('f');
  expect(
    validateWorkspace(state, { projectId: 'q', serviceId: 's', environmentId: 'f' }),
  ).toBeNull();
  expect(lastWorkspace({ ...state, environments: state.environments.slice(0, 1) })).toBeNull();
  const stored = JSON.stringify({ ...localStorage });
  expect(stored).not.toContain('Production');
  expect(stored).not.toContain('API');
});
it('allows empty projects but rejects missing and malformed selections', () => {
  expect(openWorkspace(state, 'q')).toEqual({ projectId: 'q', serviceId: '', environmentId: '' });
  expect(openWorkspace(state, 'missing')).toBeNull();
  expect(validateWorkspace(state, { projectId: 'p' })).toBeNull();
  expect(
    validateWorkspace(state, { projectId: 'p', serviceId: 's', environmentId: '' }),
  ).toBeNull();
  localStorage.setItem('envharbor-workspace:' + state.profile!.id, 'invalid');
  expect(lastWorkspace(state)).toBeNull();
});
it('keeps separate per-project selections and chooses a valid child on explicit navigation', () => {
  rememberWorkspace(state, { projectId: 'p', serviceId: 's', environmentId: 'f' });
  rememberWorkspace(state, { projectId: 'q', serviceId: '', environmentId: '' });
  expect(lastWorkspace(state)?.projectId).toBe('q');
  expect(openWorkspace(state, 'p')?.environmentId).toBe('f');
  expect(openWorkspace(state, 'p', 'missing')).toBeNull();
  expect(
    openWorkspace({ ...state, environments: state.environments.slice(0, 1) }, 'p')?.environmentId,
  ).toBe('e');
});
it('fingerprints metadata order and encrypted revisions without examining payloads', async () => {
  const original = await snapshotFingerprint(state);
  expect(await snapshotFingerprint({ ...state, projects: [...state.projects].reverse() })).not.toBe(
    original,
  );
  expect(
    await snapshotFingerprint({
      ...state,
      environments: state.environments.map((e) => ({ ...e, revision: 1 })),
    }),
  ).not.toBe(original);
  expect(
    await snapshotFingerprint({
      ...state,
      environments: state.environments.map((e) => ({
        ...e,
        payload: { secret: 'not-read' } as never,
      })),
    }),
  ).toBe(original);
});

it('marks a service order change as requiring a new backup', async () => {
  const next = {
    ...state,
    services: [...state.services, { id: 'other', project_id: 'p', name: 'Worker' }],
  };
  expect(await snapshotFingerprint({ ...next, services: [...next.services].reverse() })).not.toBe(
    await snapshotFingerprint(next),
  );
});
