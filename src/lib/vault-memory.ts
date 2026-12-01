import { useSyncExternalStore } from 'react';
let snapshot: { key: CryptoKey | null; epoch: number } = { key: null, epoch: 0 };
const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;
const notify = () => listeners.forEach((fn) => fn());
export const vaultMemory = {
  get: () => snapshot,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  unlock(key: CryptoKey, epoch: number) {
    if (snapshot.epoch !== epoch) throw new Error('The vault was locked. Please unlock again.');
    snapshot = { ...snapshot, key };
    notify();
  },
  assert(key: CryptoKey, epoch: number) {
    if (snapshot.epoch !== epoch || snapshot.key !== key)
      throw new Error('The vault was locked. Please unlock again.');
  },
  lock(broadcast = true) {
    snapshot = { key: null, epoch: snapshot.epoch + 1 };
    notify();
    if (broadcast) channel?.postMessage('lock');
  },
};
export function connectLockChannel() {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  channel = new BroadcastChannel('envharbor-lock');
  channel.onmessage = (event) => {
    if (event.data === 'lock') vaultMemory.lock(false);
  };
  return () => {
    channel?.close();
    channel = undefined;
  };
}
export function useVaultMemory() {
  return useSyncExternalStore(vaultMemory.subscribe, vaultMemory.get);
}
