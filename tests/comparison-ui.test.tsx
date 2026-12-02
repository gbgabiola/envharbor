// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { EnvironmentComparison } from '../src/components/environment-comparison';
import { encryptVariables } from '../src/lib/crypto';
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
});
function show() {
  return render(
    <EnvironmentComparison
      environments={environments}
      initialId={environments[0].id}
      vaultId={vaultId}
      vaultKey={key}
      epoch={epoch}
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
