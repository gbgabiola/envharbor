// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { PassphraseSettings } from '../src/components/passphrase-settings';
import { createVault } from '../src/lib/crypto';
import { emptyState } from '../src/lib/models';
import { repository, ConflictError } from '../src/lib/repository';
import { vaultMemory } from '../src/lib/vault-memory';
const old = 'Caffeinawa original passphrase',
  next = 'Caffeinawa updated passphrase';
let vault: Awaited<ReturnType<typeof createVault>>, epoch: number;
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vault = await createVault(old);
  epoch = vaultMemory.get().epoch;
  vaultMemory.unlock(vault.key, epoch);
});
afterEach(() => {
  cleanup();
  vaultMemory.lock(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function show() {
  render(
    <PassphraseSettings
      state={{ ...emptyState(), profile: vault.profile, vaultRevision: 7 }}
      vaultKey={vault.key}
      epoch={epoch}
    />,
  );
}
function fill(current = old) {
  fireEvent.input(screen.getByLabelText('Current master passphrase'), {
    target: { value: current },
  });
  fireEvent.input(screen.getByLabelText('New master passphrase'), { target: { value: next } });
  fireEvent.input(screen.getByLabelText('Confirm new master passphrase'), {
    target: { value: next },
  });
}
it('keeps credentials local and locks only after a revision-checked profile update', async () => {
  const update = vi.spyOn(repository, 'updateProfile').mockResolvedValue(undefined);
  show();
  fill();
  fireEvent.submit(
    screen.getByRole('button', { name: 'Change master passphrase' }).closest('form')!,
  );
  await waitFor(() => expect(vaultMemory.get().key).toBeNull(), { timeout: 10000 });
  expect(update.mock.calls[0][1]).toBe(7);
  expect(JSON.stringify(update.mock.calls)).not.toContain(next);
  expect(JSON.stringify(update.mock.calls)).not.toContain(old);
  expect(update.mock.calls[0][0].recovery).toEqual(vault.profile.recovery);
});
it('does not write for an incorrect current passphrase', async () => {
  const update = vi.spyOn(repository, 'updateProfile').mockResolvedValue(undefined);
  show();
  fill('incorrect');
  fireEvent.submit(
    screen.getByRole('button', { name: 'Change master passphrase' }).closest('form')!,
  );
  await screen.findByRole('alert', {}, { timeout: 10000 });
  expect(update).not.toHaveBeenCalled();
  expect(vaultMemory.get().key).toBe(vault.key);
});
it('blocks repeated writes after a conflicting profile update and offers a fresh unlock', async () => {
  const update = vi.spyOn(repository, 'updateProfile').mockRejectedValue(new ConflictError());
  show();
  fill();
  fireEvent.submit(
    screen.getByRole('button', { name: 'Change master passphrase' }).closest('form')!,
  );
  await screen.findByRole('button', { name: 'Lock and reload vault' }, { timeout: 10000 });
  expect(update).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Lock and reload vault' }));
  expect(vaultMemory.get().key).toBeNull();
});
it('does not restore an unlocked session after a late profile-save response', async () => {
  let finish!: () => void;
  const update = vi.spyOn(repository, 'updateProfile').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  show();
  fill();
  fireEvent.submit(
    screen.getByRole('button', { name: 'Change master passphrase' }).closest('form')!,
  );
  await waitFor(() => expect(update).toHaveBeenCalledOnce(), { timeout: 10000 });
  act(() => vaultMemory.lock(false));
  await act(async () => finish());
  expect(vaultMemory.get().key).toBeNull();
});
