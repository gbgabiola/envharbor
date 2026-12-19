// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Backups } from '../src/components/backups';
import { createVault } from '../src/lib/crypto';
import { emptyState } from '../src/lib/models';
import { vaultMemory } from '../src/lib/vault-memory';
import * as backup from '../src/lib/backup';
import * as utils from '../src/lib/utils';
afterEach(() => {
  cleanup();
  vaultMemory.lock(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function reviewRestore(credential: string) {
  fireEvent.change(screen.getByLabelText('Backup master passphrase'), {
    target: { value: credential },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review restore' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Restore backup' }));
}
it('shows a failed restore outside the dialog and lets the user retry', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const created = await createVault('Caffeinawa backup restore passphrase'),
    state = { ...emptyState(), profile: created.profile };
  const epoch = vaultMemory.get().epoch;
  vaultMemory.unlock(created.key, epoch);
  vi.spyOn(utils, 'fileText').mockResolvedValue('{"backup":true}');
  const read = vi.spyOn(backup, 'readBackup').mockRejectedValue(new Error('wrong passphrase'));
  render(
    <Backups
      state={state}
      vaultKey={created.key}
      epoch={epoch}
      reload={vi.fn()}
      notify={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Encrypted backup file'), {
    target: { files: [new File(['{}'], 'vault.envharbor')] },
  });
  await waitFor(() => expect(utils.fileText).toHaveBeenCalledOnce());
  await reviewRestore('first attempt');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('alert').textContent).toMatch(/^Restore failed/);
  const credential = screen.getByLabelText<HTMLInputElement>('Backup master passphrase');
  expect(credential.value).toBe('');
  await waitFor(() => expect(document.activeElement).toBe(credential));
  await reviewRestore('second attempt');
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(read).toHaveBeenLastCalledWith('{"backup":true}', 'second attempt', false);
});
it('keeps the confirmation open while the restore is running', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const created = await createVault('Caffeinawa backup restore passphrase'),
    state = { ...emptyState(), profile: created.profile };
  const epoch = vaultMemory.get().epoch;
  vaultMemory.unlock(created.key, epoch);
  vi.spyOn(utils, 'fileText').mockResolvedValue('{"backup":true}');
  vi.spyOn(backup, 'readBackup').mockReturnValue(new Promise(() => {}));
  render(
    <Backups
      state={state}
      vaultKey={created.key}
      epoch={epoch}
      reload={vi.fn()}
      notify={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Encrypted backup file'), {
    target: { files: [new File(['{}'], 'vault.envharbor')] },
  });
  await waitFor(() => expect(utils.fileText).toHaveBeenCalledOnce());
  await reviewRestore('pending attempt');
  const dialog = screen.getByRole('dialog');
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true),
  );
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Close dialog' }).disabled).toBe(
    true,
  );
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBe(dialog);
});
