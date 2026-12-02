import { beforeEach, expect, it, vi } from 'vitest';
import { vaultMemory } from '../src/lib/vault-memory';
import { preloadVault, takeVaultLoad } from '../src/lib/vault-preload';
const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../src/lib/backend', () => ({ api: mocks.api, demoMode: false }));
beforeEach(() => {
  vaultMemory.lock(false);
  mocks.api.mockReset();
});
it('starts the encrypted request before application loading and consumes it only once', async () => {
  mocks.api.mockResolvedValue({ encrypted: 'synthetic' });
  preloadVault();
  preloadVault();
  expect(mocks.api).toHaveBeenCalledExactlyOnceWith('vault');
  expect(await takeVaultLoad()).toEqual({ encrypted: 'synthetic' });
  expect(mocks.api).toHaveBeenCalledTimes(1);
  await takeVaultLoad();
  expect(mocks.api).toHaveBeenCalledTimes(2);
});
it('rejects an outstanding response after locking and discards the preloaded result', async () => {
  let finish!: (value: unknown) => void;
  mocks.api.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  preloadVault();
  const pending = takeVaultLoad();
  const rejected = expect(pending).rejects.toThrow('locked');
  vaultMemory.lock(false);
  finish({ encrypted: 'stale' });
  await rejected;
  mocks.api.mockResolvedValueOnce({ encrypted: 'fresh' });
  expect(await takeVaultLoad()).toEqual({ encrypted: 'fresh' });
});
it('retries normally after a failed preload', async () => {
  mocks.api
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ encrypted: 'fresh' });
  preloadVault();
  await Promise.resolve();
  expect(await takeVaultLoad()).toEqual({ encrypted: 'fresh' });
});
it('does not prefetch a second snapshot while the vault is unlocked', () => {
  vaultMemory.unlock({} as CryptoKey, vaultMemory.get().epoch);
  preloadVault();
  expect(mocks.api).not.toHaveBeenCalled();
});
