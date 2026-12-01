import { describe, expect, it } from 'vitest';
import {
  createVault,
  unlockVault,
  recoverVault,
  encryptVariables,
  decryptVariables,
  decode,
  encode,
} from '../src/lib/crypto';
import { createBackup, readBackup, prepareRestore } from '../src/lib/backup';
import type { VaultState } from '../src/lib/models';
const passphrase = 'correct horse harbor battery';
describe('vault encryption and portable backups', () => {
  it('rejects wrong credentials, tampering, and payload swaps; uses fresh nonces', async () => {
    const vault = await createVault(passphrase);
    expect(vault.key.extractable).toBe(false);
    await expect(unlockVault(vault.profile, 'incorrect passphrase')).rejects.toThrow(
      'Unable to unlock',
    );
    const key = await unlockVault(vault.profile, passphrase);
    const id = crypto.randomUUID(),
      rows = [
        { id: crypto.randomUUID(), key: 'API_KEY', value: 'secret-marker-α', note: 'private-note' },
      ];
    const a = await encryptVariables(key, vault.profile.id, id, rows);
    const b = await encryptVariables(key, vault.profile.id, id, rows);
    expect(a.iv).not.toBe(b.iv);
    expect(JSON.stringify(a)).not.toContain('API_KEY');
    expect(JSON.stringify(a)).not.toContain('secret-marker');
    expect(await decryptVariables(key, vault.profile.id, id, a)).toEqual(rows);
    await expect(decryptVariables(key, vault.profile.id, crypto.randomUUID(), a)).rejects.toThrow();
    const altered = decode(a.data);
    altered[0] ^= 1;
    await expect(
      decryptVariables(key, vault.profile.id, id, { ...a, data: encode(altered) }),
    ).rejects.toThrow();
    await expect(
      decryptVariables(key, vault.profile.id, id, { ...a, version: 2 } as never),
    ).rejects.toThrow();
    await expect(
      unlockVault({ ...vault.profile, formatVersion: 2 } as never, passphrase),
    ).rejects.toThrow();
  });
  it('recovers without changing the data key and replaces the passphrase wrapper', async () => {
    const vault = await createVault(passphrase),
      id = crypto.randomUUID();
    const cipher = await encryptVariables(vault.key, vault.profile.id, id, []);
    const recovered = await recoverVault(
      vault.profile,
      vault.recoveryKey,
      'a different strong passphrase',
    );
    await expect(unlockVault(recovered.profile, passphrase)).rejects.toThrow();
    const key = await unlockVault(recovered.profile, 'a different strong passphrase');
    expect(await decryptVariables(key, vault.profile.id, id, cipher)).toEqual([]);
    expect(await unlockVault(recovered.profile, vault.recoveryKey, true)).toBeInstanceOf(CryptoKey);
    await expect(recoverVault(vault.profile, 'wrong', passphrase)).rejects.toThrow();
  });
  it('reads a self-contained backup using either credential and re-encrypts a restore', async () => {
    const source = await createVault(passphrase),
      destination = await createVault('another independent passphrase');
    const project = crypto.randomUUID(),
      service = crypto.randomUUID(),
      environment = crypto.randomUUID();
    const variables = [
      { id: crypto.randomUUID(), key: 'TOKEN', value: 'portable-secret', note: 'encrypted note' },
    ];
    const state: VaultState = {
      profile: source.profile,
      vaultRevision: 0,
      projects: [{ id: project, vault_id: source.profile.id, name: 'Example' }],
      services: [{ id: service, project_id: project, name: 'API' }],
      environments: [
        {
          id: environment,
          service_id: service,
          name: 'Development',
          revision: 0,
          updated_at: new Date().toISOString(),
          payload: await encryptVariables(source.key, source.profile.id, environment, variables),
        },
      ],
    };
    const backup = await createBackup(state, source.key),
      text = JSON.stringify(backup);
    expect(text).not.toContain('portable-secret');
    expect(text).not.toContain('Example');
    const bundle = await readBackup(text, passphrase);
    expect(await readBackup(text, source.recoveryKey, true)).toEqual(bundle);
    const restored = await prepareRestore(bundle, destination.profile, destination.key);
    expect(restored.projects[0].id).not.toBe(project);
    expect(
      await decryptVariables(
        destination.key,
        destination.profile.id,
        restored.environments[0].id,
        restored.environments[0].payload,
      ),
    ).toEqual(variables);
    await expect(
      decryptVariables(
        source.key,
        destination.profile.id,
        restored.environments[0].id,
        restored.environments[0].payload,
      ),
    ).rejects.toThrow();
    await expect(
      readBackup(JSON.stringify({ ...backup, formatVersion: 9 }), passphrase),
    ).rejects.toThrow();
    await expect(readBackup(text, 'wrong')).rejects.toThrow();
    const data = decode(backup.payload.data);
    data[5] ^= 1;
    await expect(
      readBackup(
        JSON.stringify({ ...backup, payload: { ...backup.payload, data: encode(data) } }),
        passphrase,
      ),
    ).rejects.toThrow();
  });
});
