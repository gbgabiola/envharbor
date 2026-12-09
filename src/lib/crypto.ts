import {
  cipherSchema,
  profileSchema,
  variablesSchema,
  type Cipher,
  type Profile,
  type Variable,
} from './models';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const bytes = (size: number) => crypto.getRandomValues(new Uint8Array(size));
export function encode(value: Uint8Array): string {
  let text = '';
  for (let start = 0; start < value.length; start += 8192)
    text += String.fromCharCode(...value.subarray(start, start + 8192));
  return btoa(text);
}
export function decode(value: string): Uint8Array<ArrayBuffer> {
  try {
    return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  } catch {
    throw new Error('Invalid encrypted data.');
  }
}
async function importDataKey(raw: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function passphraseKey(passphrase: string, kdf: Profile['kdf']) {
  const salt = decode(kdf.salt);
  if (salt.length < 16 || salt.length > 64) throw new Error('Invalid encryption parameters.');
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: kdf.iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
async function recoveryWrappingKey(recovery: string) {
  const raw = decode(recovery.trim().replace(/-/g, '+').replace(/_/g, '/'));
  if (raw.length !== 32) throw new Error('Use the complete recovery key.');
  try {
    return await importDataKey(raw);
  } finally {
    raw.fill(0);
  }
}
async function sealBytes(
  key: CryptoKey,
  raw: Uint8Array<ArrayBuffer>,
  context: string,
): Promise<Cipher> {
  const iv = bytes(12);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(context), tagLength: 128 },
    key,
    raw,
  );
  return { version: 1, iv: encode(iv), data: encode(new Uint8Array(data)) };
}
async function openBytes(key: CryptoKey, input: Cipher, context: string) {
  const cipher = cipherSchema.parse(input);
  const iv = decode(cipher.iv),
    data = decode(cipher.data);
  if (iv.length !== 12 || data.length < 16) throw new Error('Invalid encrypted data.');
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(context), tagLength: 128 },
      key,
      data,
    ),
  );
}
export async function encryptJSON(key: CryptoKey, value: unknown, context: string) {
  const raw = encoder.encode(JSON.stringify(value));
  try {
    return await sealBytes(key, raw, context);
  } finally {
    raw.fill(0);
  }
}
export async function decryptJSON(
  key: CryptoKey,
  cipher: Cipher,
  context: string,
): Promise<unknown> {
  const raw = await openBytes(key, cipher, context);
  try {
    return JSON.parse(decoder.decode(raw));
  } finally {
    raw.fill(0);
  }
}
export function validatePassphrase(passphrase: string) {
  if (passphrase.length < 16 || passphrase.length > 1024)
    throw new Error('Use a master passphrase of 16–1,024 characters.');
}
export async function createVault(passphrase: string) {
  validatePassphrase(passphrase);
  const raw = bytes(32),
    recoveryBytes = bytes(32);
  const id = crypto.randomUUID();
  const kdf: Profile['kdf'] = {
    name: 'PBKDF2',
    hash: 'SHA-256',
    iterations: 600_000,
    salt: encode(bytes(16)),
  };
  const recoveryKey = encode(recoveryBytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  try {
    const profile: Profile = {
      id,
      formatVersion: 1,
      kdf,
      passphrase: await sealBytes(
        await passphraseKey(passphrase, kdf),
        raw,
        'envharbor:wrap:passphrase:' + id,
      ),
      recovery: await sealBytes(
        await importDataKey(recoveryBytes),
        raw,
        'envharbor:wrap:recovery:' + id,
      ),
    };
    return { profile, key: await importDataKey(raw), recoveryKey };
  } finally {
    raw.fill(0);
    recoveryBytes.fill(0);
  }
}
export async function unlockVault(input: Profile, credential: string, recovery = false) {
  const profile = profileSchema.parse(input);
  try {
    const key = recovery
      ? await recoveryWrappingKey(credential)
      : await passphraseKey(credential, profile.kdf);
    const raw = await openBytes(
      key,
      recovery ? profile.recovery : profile.passphrase,
      'envharbor:wrap:' + (recovery ? 'recovery:' : 'passphrase:') + profile.id,
    );
    try {
      if (raw.length !== 32) throw new Error();
      return await importDataKey(raw);
    } finally {
      raw.fill(0);
    }
  } catch {
    throw new Error('Unable to unlock. Check your credential and the file integrity.');
  }
}
export async function recoverVault(input: Profile, recoveryKey: string, passphrase: string) {
  validatePassphrase(passphrase);
  const profile = profileSchema.parse(input);
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = await openBytes(
      await recoveryWrappingKey(recoveryKey),
      profile.recovery,
      'envharbor:wrap:recovery:' + profile.id,
    );
  } catch {
    throw new Error('Unable to recover. Check your recovery key.');
  }
  try {
    const kdf = { ...profile.kdf, salt: encode(bytes(16)) };
    return {
      key: await importDataKey(raw),
      profile: {
        ...profile,
        kdf,
        passphrase: await sealBytes(
          await passphraseKey(passphrase, kdf),
          raw,
          'envharbor:wrap:passphrase:' + profile.id,
        ),
      },
    };
  } finally {
    raw.fill(0);
  }
}
export async function changePassphrase(
  input: Profile,
  current: string,
  next: string,
): Promise<Profile> {
  validatePassphrase(next);
  if (current === next) throw new Error('Choose a different master passphrase.');
  const profile = profileSchema.parse(input);
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = await openBytes(
      await passphraseKey(current, profile.kdf),
      profile.passphrase,
      'envharbor:wrap:passphrase:' + profile.id,
    );
  } catch {
    throw new Error('The current master passphrase is incorrect.');
  }
  try {
    if (raw.length !== 32) throw new Error('Invalid vault key.');
    const kdf = { ...profile.kdf, salt: encode(bytes(16)) };
    return {
      ...profile,
      kdf,
      passphrase: await sealBytes(
        await passphraseKey(next, kdf),
        raw,
        'envharbor:wrap:passphrase:' + profile.id,
      ),
    };
  } finally {
    raw.fill(0);
  }
}
const environmentContext = (vaultId: string, environmentId: string) =>
  'envharbor:variables:1:' + vaultId + ':' + environmentId;
export function encryptVariables(
  key: CryptoKey,
  vaultId: string,
  environmentId: string,
  variables: Variable[],
) {
  return encryptJSON(
    key,
    { version: 1, variables: variablesSchema.parse(variables) },
    environmentContext(vaultId, environmentId),
  );
}
export async function decryptVariables(
  key: CryptoKey,
  vaultId: string,
  environmentId: string,
  cipher: Cipher,
) {
  const value = await decryptJSON(key, cipher, environmentContext(vaultId, environmentId));
  if (
    !value ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 1 ||
    !('variables' in value)
  )
    throw new Error('Unsupported variable format.');
  return variablesSchema.parse(value.variables);
}
