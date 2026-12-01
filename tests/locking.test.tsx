// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import { vaultMemory } from '../src/lib/vault-memory';
import { useAutoLock, IDLE_MS } from '../src/hooks/use-auto-lock';
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vaultMemory.lock(false);
});
describe('vault memory lifecycle', () => {
  it('rejects late unlocks and writes after locking', () => {
    const epoch = vaultMemory.get().epoch,
      key = {} as CryptoKey;
    vaultMemory.unlock(key, epoch);
    vaultMemory.lock(false);
    expect(vaultMemory.get().key).toBeNull();
    expect(() => vaultMemory.unlock(key, epoch)).toThrow();
    expect(() => vaultMemory.assert(key, epoch)).toThrow();
  });
  it('locks before expired input can extend a suspended session', () => {
    vi.useFakeTimers();
    vi.stubGlobal('BroadcastChannel', undefined);
    renderHook(() => useAutoLock());
    const epoch = vaultMemory.get().epoch;
    vaultMemory.unlock({} as CryptoKey, epoch);
    vi.setSystemTime(Date.now() + IDLE_MS + 1);
    act(() => {
      window.dispatchEvent(new Event('keydown'));
    });
    expect(vaultMemory.get().key).toBeNull();
  });
});
