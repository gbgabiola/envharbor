import { api, demoMode } from './backend';
import { vaultMemory } from './vault-memory';
let pending: { epoch: number; promise: Promise<unknown> } | undefined;
vaultMemory.subscribe(() => {
  if (pending && (pending.epoch !== vaultMemory.get().epoch || vaultMemory.get().key))
    pending = undefined;
});
export function preloadVault() {
  if (demoMode || pending || vaultMemory.get().key) return;
  const entry = { epoch: vaultMemory.get().epoch, promise: api('vault') };
  pending = entry;
  void entry.promise.catch(() => {
    if (pending === entry) pending = undefined;
  });
}
export async function takeVaultLoad(): Promise<unknown> {
  const epoch = vaultMemory.get().epoch;
  const entry = pending?.epoch === epoch ? pending : undefined;
  pending = undefined;
  const value = await (entry?.promise ?? api('vault'));
  if (vaultMemory.get().epoch !== epoch) throw new Error('The vault was locked. Reload to retry.');
  return value;
}
