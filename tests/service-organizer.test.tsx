// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ServiceOrganizer } from '../src/components/service-organizer';
import { vaultMemory } from '../src/lib/vault-memory';
import { repository, ConflictError } from '../src/lib/repository';
let key: CryptoKey, epoch: number;
const services = ['One', 'Two'].map((name, index) => ({
  id: String(index),
  project_id: 'project',
  name,
}));
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  epoch = vaultMemory.get().epoch;
  vaultMemory.unlock(key, epoch);
});
afterEach(() => {
  cleanup();
  vaultMemory.lock(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function show() {
  const reload = vi.fn().mockResolvedValue(undefined),
    onClose = vi.fn(),
    notify = vi.fn();
  render(
    <ServiceOrganizer
      services={services}
      projectId="project"
      projectName="Project"
      vaultKey={key}
      epoch={epoch}
      reload={reload}
      onClose={onClose}
      notify={notify}
    />,
  );
  return { reload, onClose, notify };
}
it('disables unchanged and reverted saves and atomically submits the draft', async () => {
  const save = vi.spyOn(repository, 'organizeServices').mockResolvedValue(undefined);
  const { reload, onClose } = show();
  expect((screen.getByRole('button', { name: 'Save order' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder One' }), { key: 'End' });
  expect((screen.getByRole('button', { name: 'Save order' }) as HTMLButtonElement).disabled).toBe(
    false,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder One' }), { key: 'Home' });
  expect((screen.getByRole('button', { name: 'Save order' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Move One later' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith('project', ['0', '1'], ['1', '0']);
  expect(reload).toHaveBeenCalledOnce();
});
it('preserves a conflicted draft and confirms discard before reloading', async () => {
  vi.spyOn(repository, 'organizeServices').mockRejectedValue(new ConflictError());
  const { reload } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Move One later' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await screen.findByRole('alert');
  expect((screen.getByRole('button', { name: 'Save order' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(reload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
});
it('confirms dirty cancellation and clears the organizer immediately on lock', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Move One later' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  act(() => vaultMemory.lock(false));
  expect(screen.queryByRole('heading', { name: 'Organize services' })).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});
