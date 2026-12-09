import { expect, it } from 'vitest';
import {
  createVault,
  changePassphrase,
  unlockVault,
  encryptVariables,
  decryptVariables,
} from '../src/lib/crypto';
import { createBackup, readBackup } from '../src/lib/backup';
import { emptyState } from '../src/lib/models';
it('rewraps the same vault key while preserving recovery and older backups', async () => {
  const old = 'Caffeinawa original operations passphrase',
    next = 'Caffeinawa renewed operations passphrase';
  const vault = await createVault(old),
    id = crypto.randomUUID();
  const payload = await encryptVariables(vault.key, vault.profile.id, id, []);
  const backup = JSON.stringify(
    await createBackup({ ...emptyState(), profile: vault.profile }, vault.key),
  );
  const profile = await changePassphrase(vault.profile, old, next);
  expect(profile.kdf.salt).not.toBe(vault.profile.kdf.salt);
  expect(profile.recovery).toEqual(vault.profile.recovery);
  await expect(unlockVault(profile, old)).rejects.toThrow();
  expect(await decryptVariables(await unlockVault(profile, next), profile.id, id, payload)).toEqual(
    [],
  );
  expect(
    await decryptVariables(
      await unlockVault(profile, vault.recoveryKey, true),
      profile.id,
      id,
      payload,
    ),
  ).toEqual([]);
  await expect(readBackup(backup, old)).resolves.toHaveProperty('formatVersion', 1);
  await expect(readBackup(backup, next)).rejects.toThrow();
  await expect(changePassphrase(vault.profile, 'incorrect', next)).rejects.toThrow(
    'current master passphrase',
  );
  await expect(changePassphrase(vault.profile, old, old)).rejects.toThrow('different');
});
