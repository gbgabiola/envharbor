// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import { EnvironmentComparison } from '../src/components/environment-comparison';
import { repository, ConflictError } from '../src/lib/repository';
import { encryptVariables, decryptVariables } from '../src/lib/crypto';
import { vaultMemory } from '../src/lib/vault-memory';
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
    ['Development', 'Production'].map(async (name, index) => {
      const id = crypto.randomUUID();
      return {
        id,
        service_id: 'service',
        name,
        revision: 0,
        updated_at: new Date().toISOString(),
        payload: await encryptVariables(key, vaultId, id, [
          {
            id: crypto.randomUUID(),
            key: 'API_KEY',
            value: index ? 'production-secret' : 'development-secret',
            note: 'private-note',
          },
          { id: crypto.randomUUID(), key: 'SAME', value: 'shared-secret', note: '' },
          ...(index
            ? []
            : [{ id: crypto.randomUUID(), key: 'DEV_ONLY', value: 'local-secret', note: '' }]),
        ]),
      };
    }),
  );
});
afterEach(() => {
  cleanup();
  vaultMemory.lock(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function show(reload = vi.fn().mockResolvedValue(undefined)) {
  return render(
    <EnvironmentComparison
      environments={environments}
      initialId={environments[0].id}
      vaultId={vaultId}
      vaultKey={key}
      epoch={epoch}
      reload={reload}
      onClose={vi.fn()}
    />,
  );
}
describe('encrypted environment comparison UI', () => {
  it('limits rendered rows and resets pagination when searching', async () => {
    const variables = Array.from({ length: 101 }, (_, index) => ({
      id: crypto.randomUUID(),
      key: 'ROW_' + String(index).padStart(3, '0'),
      value: 'synthetic-large',
      note: '',
    }));
    environments[0].payload = await encryptVariables(key, vaultId, environments[0].id, variables);
    environments[1].payload = await encryptVariables(key, vaultId, environments[1].id, []);
    show();
    await screen.findByText('ROW_000');
    expect(screen.getAllByRole('row')).toHaveLength(101);
    expect(screen.queryByText('ROW_100')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('ROW_100')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search compared variable names'), {
      target: { value: 'ROW_000' },
    });
    expect(screen.getByText('ROW_000')).toBeTruthy();
  });
  it('shows differences with real encrypted collections without exposing values or notes', async () => {
    show();
    await screen.findByText('Different value');
    expect(screen.getByText('Only in Development')).toBeTruthy();
    expect(screen.queryByText('SAME')).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /production-secret|development-secret|private-note|shared-secret|local-secret/,
    );
    fireEvent.click(screen.getByLabelText('Show differences only'));
    expect(screen.getByText('SAME')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search compared variable names'), {
      target: { value: 'API_KEY' },
    });
    expect(screen.queryByText('SAME')).toBeNull();
  });
  it('requires distinct environments and removes previous results while changing selection', async () => {
    show();
    await screen.findByText('Different value');
    fireEvent.change(screen.getByLabelText('Second environment'), {
      target: { value: environments[0].id },
    });
    expect(screen.getByText('Choose two different environments.')).toBeTruthy();
    expect(screen.queryByText('API_KEY')).toBeNull();
  });
  it('removes decrypted names when the vault is locked', async () => {
    show();
    await screen.findByText('Different value');
    act(() => vaultMemory.lock(false));
    expect(screen.queryByText('API_KEY')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('fails safely for ciphertext swapped between environments', async () => {
    environments[1] = { ...environments[1], payload: environments[0].payload };
    show();
    await screen.findByRole('alert');
    expect(screen.queryByText('API_KEY')).toBeNull();
  });
});

describe('comparison editing safeguards', () => {
  it('reveals only one side, remasks on blur and deadline, and copies explicitly', async () => {
    show();
    await screen.findByText('Different value');
    const copy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: copy },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal API_KEY in Development' }));
    expect(screen.getByText('development-secret')).toBeTruthy();
    expect(screen.queryByText('production-secret')).toBeNull();
    fireEvent(window, new Event('blur'));
    expect(screen.queryByText('development-secret')).toBeNull();
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal API_KEY in Development' }));
    act(() => vi.advanceTimersByTime(15000));
    expect(screen.queryByText('development-secret')).toBeNull();
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Copy value of API_KEY in Production' }));
    await screen.findByText(/Value copied from Production/);
    expect(copy).toHaveBeenCalledExactlyOnceWith('production-secret');
    copy.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy value of API_KEY in Production' }));
    await screen.findByText(/Clipboard unavailable/);
  });
  it('encrypts and saves only the destination collection at its original revision', async () => {
    const original = await decryptVariables(
      key,
      vaultId,
      environments[1].id,
      environments[1].payload,
    );
    const save = vi.spyOn(repository, 'saveEnvironment').mockResolvedValue(undefined);
    show();
    await screen.findByText('Different value');
    fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'updated-production' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to Production' }));
    await screen.findByText('Saved API_KEY in Production.');
    expect(save).toHaveBeenCalledTimes(1);
    const [id, revision, payload] = save.mock.calls[0];
    expect([id, revision]).toEqual([environments[1].id, 0]);
    const rows = await decryptVariables(key, vaultId, id, payload);
    expect(rows).toEqual(
      original.map((row) =>
        row.key === 'API_KEY' ? { ...row, value: 'updated-production' } : row,
      ),
    );
    expect(JSON.stringify(payload)).not.toContain('updated-production');
    const source = await decryptVariables(
      key,
      vaultId,
      environments[0].id,
      environments[0].payload,
    );
    expect(source.find((row) => row.key === 'API_KEY')?.value).toBe('development-secret');
  });
  it('adds a missing variable without changing other destination entries', async () => {
    const save = vi.spyOn(repository, 'saveEnvironment').mockResolvedValue(undefined);
    show();
    await screen.findByText('Only in Development');
    fireEvent.click(screen.getByRole('button', { name: 'Add in Production' }));
    expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'added-production' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to Production' }));
    await screen.findByText('Saved DEV_ONLY in Production.');
    const [id, , payload] = save.mock.calls[0];
    const rows = await decryptVariables(key, vaultId, id, payload);
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.key === 'DEV_ONLY')?.value).toBe('added-production');
    expect(rows.find((row) => row.key === 'API_KEY')?.value).toBe('production-secret');
  });
  it('requires a reviewed destination confirmation before transferring a value and note', async () => {
    const save = vi.spyOn(repository, 'saveEnvironment').mockResolvedValue(undefined);
    show();
    await screen.findByText('Different value');
    fireEvent.click(
      screen.getByRole('button', { name: 'Use in Production: copy API_KEY from Development' }),
    );
    expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe(
      'development-secret',
    );
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Review copy to Production' }));
    expect(screen.getByRole('dialog', { name: 'Copy API_KEY to Production?' })).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm copy to Production' }));
    await screen.findByText('Saved API_KEY in Production.');
    const [id, , payload] = save.mock.calls[0];
    const rows = await decryptVariables(key, vaultId, id, payload);
    expect(rows.find((row) => row.key === 'API_KEY')?.value).toBe('development-secret');
    expect(rows.find((row) => row.key === 'API_KEY')?.note).toBe('private-note');
  });
  it('preserves a conflicting draft and requires explicit discard before reloading', async () => {
    vi.spyOn(repository, 'saveEnvironment').mockRejectedValue(new ConflictError());
    const reload = vi.fn().mockResolvedValue(undefined);
    show(reload);
    await screen.findByText('Different value');
    fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'conflicting-draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to Production' }));
    await screen.findByText(/This environment changed elsewhere/);
    expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe('conflicting-draft');
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe('conflicting-draft');
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(reload).toHaveBeenCalledOnce();
  });
  it('blocks further edits after a successful save whose refresh failed', async () => {
    const save = vi.spyOn(repository, 'saveEnvironment').mockResolvedValue(undefined);
    const reload = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    show(reload);
    await screen.findByText('Different value');
    fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'saved-before-offline' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to Production' }));
    await screen.findByText(/Saved successfully, but/);
    expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe(
      'saved-before-offline',
    );
    expect(
      (screen.getByRole('button', { name: 'Save to Production' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(save).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByLabelText('Value')).toBeNull());
    expect(
      (screen.getByRole('button', { name: 'Edit API_KEY in Production' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
  it('clears an unsaved editor and revealed secrets on lock', async () => {
    show();
    await screen.findByText('Different value');
    fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'unsaved-secret' } });
    act(() => vaultMemory.lock(false));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByDisplayValue('unsaved-secret')).toBeNull();
    expect(document.body.textContent).not.toMatch(/API_KEY|production-secret/);
  });
});

it('does not restore decrypted UI when a pending save finishes after locking', async () => {
  let finish!: () => void;
  const save = vi.spyOn(repository, 'saveEnvironment').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const reload = vi.fn().mockResolvedValue(undefined);
  show(reload);
  await screen.findByText('Different value');
  fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'in-flight-secret' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save to Production' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  act(() => vaultMemory.lock(false));
  await act(async () => finish());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByDisplayValue('in-flight-secret')).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});
it('discards a changed draft only after explicit confirmation', async () => {
  show();
  await screen.findByText('Different value');
  fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'discard-me' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(screen.queryByDisplayValue('discard-me')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
  expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe('production-secret');
});

it('does not save unchanged or reverted comparison edits', async () => {
  const save = vi.spyOn(repository, 'saveEnvironment').mockResolvedValue(undefined);
  show();
  await screen.findByText('Different value');
  fireEvent.click(screen.getByRole('button', { name: 'Edit API_KEY in Production' }));
  const button = screen.getByRole('button', { name: 'Save to Production' }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.submit(button.closest('form')!);
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'changed' } });
  expect(button.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'production-secret' } });
  expect(button.disabled).toBe(true);
});
it('does not offer to save a transfer with an identical destination value and note', async () => {
  show();
  await screen.findByText('Different value');
  fireEvent.click(screen.getByLabelText('Show differences only'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Use in Production: copy SAME from Development' }),
  );
  expect(
    (screen.getByRole('button', { name: 'Review copy to Production' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});
