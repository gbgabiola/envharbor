// @vitest-environment jsdom
import { useState } from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VaultApplication } from '../src/components/vault-application';
import { vaultMemory } from '../src/lib/vault-memory';
const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../src/lib/repository', () => ({ repository: { load: mocks.load } }));
vi.mock('../src/hooks/use-auto-lock', () => ({ useAutoLock: () => {} }));
vi.mock('../src/components/vault-access', () => ({ VaultAccess: () => <p>Locked access</p> }));
vi.mock('../src/components/console', () => ({
  Console: function Console({ reload }: { reload: () => Promise<void> }) {
    const [draft, setDraft] = useState('');
    const [error, setError] = useState('');
    return (
      <div>
        <label>
          Unsaved draft
          <input value={draft} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <button onClick={() => void reload().catch(() => setError('Refresh failed'))}>
          Reload vault
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  },
}));
beforeEach(() => {
  mocks.load.mockReset();
  vaultMemory.unlock({} as CryptoKey, vaultMemory.get().epoch);
});
afterEach(() => {
  act(() => vaultMemory.lock(false));
  cleanup();
});
it('keeps an active draft mounted when refreshing previously loaded encrypted data fails', async () => {
  mocks.load
    .mockResolvedValueOnce({ profile: { id: 'synthetic' } })
    .mockRejectedValue(new Error('offline'));
  render(<VaultApplication />);
  const input = await screen.findByLabelText('Unsaved draft');
  fireEvent.change(input, { target: { value: 'synthetic-draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reload vault' }));
  await screen.findByRole('alert');
  expect((screen.getByLabelText('Unsaved draft') as HTMLInputElement).value).toBe(
    'synthetic-draft',
  );
  expect(screen.queryByText('Your vault is temporarily unavailable.')).toBeNull();
});
it('shows connection recovery guidance if the initial vault load fails', async () => {
  mocks.load.mockRejectedValue(new Error('offline'));
  render(<VaultApplication />);
  await screen.findByText('Your vault is temporarily unavailable.');
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeTruthy();
  expect(screen.queryByLabelText('Unsaved draft')).toBeNull();
});
