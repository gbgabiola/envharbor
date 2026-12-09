// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { Backups } from '../src/components/backups';
import { createVault } from '../src/lib/crypto';
import { emptyState, type Backup } from '../src/lib/models';
import { vaultMemory } from '../src/lib/vault-memory';
import { repository } from '../src/lib/repository';
import * as backup from '../src/lib/backup';
import * as utils from '../src/lib/utils';
afterEach(() => {
  cleanup();
  vaultMemory.lock(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('does not download a backup whose preparation completes after locking', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const created = await createVault('Caffeinawa backup operations passphrase'),
    state = { ...emptyState(), profile: created.profile };
  const epoch = vaultMemory.get().epoch;
  vaultMemory.unlock(created.key, epoch);
  vi.spyOn(repository, 'load').mockResolvedValue(state);
  let finish!: () => void;
  const prepare = vi.spyOn(backup, 'createBackup').mockImplementation(
    () =>
      new Promise<Backup>((resolve) => {
        finish = () => resolve({} as Backup);
      }),
  );
  const download = vi.spyOn(utils, 'downloadFile').mockImplementation(() => {});
  render(
    <Backups
      state={state}
      vaultKey={created.key}
      epoch={epoch}
      reload={vi.fn()}
      notify={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Download encrypted backup' }));
  await waitFor(() => expect(prepare).toHaveBeenCalledOnce());
  act(() => vaultMemory.lock(false));
  await act(async () => finish());
  expect(download).not.toHaveBeenCalled();
});
