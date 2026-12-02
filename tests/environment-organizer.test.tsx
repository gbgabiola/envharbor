// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EnvironmentOrganizer } from '../src/components/environment-organizer';
import { decryptVariables, encryptVariables } from '../src/lib/crypto';
import { vaultMemory } from '../src/lib/vault-memory';
import { ConflictError, repository } from '../src/lib/repository';
import type { Environment } from '../src/lib/models';
let key: CryptoKey, epoch: number, vaultId: string, environments: Environment[];
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  epoch = vaultMemory.get().epoch;
  vaultMemory.unlock(key, epoch);
  vaultId = crypto.randomUUID();
  environments = await Promise.all(
    ['Development', 'Staging', 'Production'].map(async (name) => {
      const id = crypto.randomUUID();
      return {
        id,
        service_id: 'service',
        name,
        revision: 0,
        updated_at: new Date().toISOString(),
        payload: await encryptVariables(
          key,
          vaultId,
          id,
          ['Z_LAST', 'A_FIRST', 'MIDDLE'].map((key) => ({
            id: crypto.randomUUID(),
            key,
            value: 'synthetic-secret-' + key,
            note: 'private-note',
          })),
        ),
      };
    }),
  );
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
    <EnvironmentOrganizer
      environments={environments}
      environmentId={environments[0].id}
      serviceName="API"
      vaultId={vaultId}
      vaultKey={key}
      epoch={epoch}
      reload={reload}
      onClose={onClose}
      notify={notify}
    />,
  );
  return { reload, onClose, notify };
}
it('disables unchanged and reverted saves and never reveals values while arranging', async () => {
  show();
  await screen.findByText('A_FIRST');
  const save = screen.getByRole('button', { name: 'Save order' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder A_FIRST' }), { key: 'ArrowDown' });
  expect(save.disabled).toBe(false);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder A_FIRST' }), { key: 'ArrowUp' });
  expect(save.disabled).toBe(true);
  expect(document.body.textContent).not.toMatch(/synthetic-secret|private-note/);
});
it('saves tab order without changing the selected environment or sending variable names', async () => {
  const save = vi.spyOn(repository, 'organize').mockResolvedValue(undefined);
  const { onClose } = show();
  await screen.findByText('A_FIRST');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder Production' }), {
    key: 'ArrowLeft',
  });
  expect(screen.getByRole('heading', { name: 'Variables in Development' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].ids).toEqual([
    environments[0].id,
    environments[2].id,
    environments[1].id,
  ]);
  expect(save.mock.calls[0][0].variable).toBeUndefined();
});
it('encrypts only the selected reordered collection and preserves its values and notes', async () => {
  const save = vi.spyOn(repository, 'organize').mockResolvedValue(undefined);
  const { onClose } = show();
  await screen.findByText('A_FIRST');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder A_FIRST' }), { key: 'End' });
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const change = save.mock.calls[0][0],
    variable = change.variable!;
  expect(variable.id).toBe(environments[0].id);
  const rows = await decryptVariables(key, vaultId, variable.id, variable.payload);
  expect(rows.map((row) => row.key)).toEqual(['MIDDLE', 'Z_LAST', 'A_FIRST']);
  expect(
    rows.every((row) => row.value === 'synthetic-secret-' + row.key && row.note === 'private-note'),
  ).toBe(true);
  expect(JSON.stringify(change)).not.toMatch(/A_FIRST|synthetic-secret|private-note/);
});
it('preserves conflicting drafts and confirms discard before reloading', async () => {
  vi.spyOn(repository, 'organize').mockRejectedValue(new ConflictError());
  const { reload, onClose } = show();
  await screen.findByText('A_FIRST');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder Production' }), {
    key: 'ArrowLeft',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await screen.findByText(/changed elsewhere/);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
  expect(reload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep organizing' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(reload).toHaveBeenCalledOnce();
});
it('clears an order draft and ignores an in-flight save result when locked', async () => {
  let finish!: () => void;
  const save = vi.spyOn(repository, 'organize').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const { onClose, notify } = show();
  await screen.findByText('A_FIRST');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder A_FIRST' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  act(() => vaultMemory.lock(false));
  await act(async () => finish());
  expect(screen.queryByText('A_FIRST')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});
it('requires confirmation to discard a changed order', async () => {
  const { onClose } = show();
  await screen.findByText('A_FIRST');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder Production' }), { key: 'Home' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep organizing' }));
  expect((screen.getByRole('button', { name: 'Save order' }) as HTMLButtonElement).disabled).toBe(
    false,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(onClose).toHaveBeenCalledOnce();
});

it('keeps all variables when moving across a pagination boundary', async () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    id: crypto.randomUUID(),
    key: 'ROW_' + String(index).padStart(3, '0'),
    value: 'synthetic-' + index,
    note: '',
  }));
  environments[0].payload = await encryptVariables(key, vaultId, environments[0].id, rows);
  const save = vi.spyOn(repository, 'organize').mockResolvedValue(undefined);
  const { onClose } = show();
  await screen.findByText('ROW_000');
  expect(document.querySelectorAll('.organize-variable-row')).toHaveLength(100);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder ROW_000' }), { key: 'End' });
  expect(document.querySelectorAll('.organize-variable-row')).toHaveLength(1);
  expect(screen.getByText('Page 2 of 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const variable = save.mock.calls[0][0].variable!;
  const saved = await decryptVariables(key, vaultId, variable.id, variable.payload);
  expect(saved).toHaveLength(101);
  expect(saved.at(-1)!.key).toBe('ROW_000');
  expect(new Set(saved.map((row) => row.id)).size).toBe(101);
});
