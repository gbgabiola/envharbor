import { vaultMemory } from './vault-memory';
export const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';
export class BackendError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(path === 'session' ? 10_000 : 60_000),
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (path === 'vault' && [401, 403].includes(response.status)) {
    vaultMemory.lock();
    window.dispatchEvent(new Event('envharbor:auth'));
  }
  if (!response.ok)
    throw new BackendError(
      response.status,
      'The operation could not be completed. Check your connection and access, then retry.',
    );
  return (await response.json()) as T;
}
export async function signOut() {
  vaultMemory.lock();
  await api('auth/sign-out', {});
  const channel = new BroadcastChannel('envharbor-auth');
  channel.postMessage('signout');
  channel.close();
  window.dispatchEvent(new Event('envharbor:auth'));
}
