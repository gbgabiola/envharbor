import { describe, expect, it, vi } from 'vitest';
const pool = vi.hoisted(() =>
  vi.fn(function Pool() {
    throw new Error('Session verification required');
  }),
);
vi.mock('@neondatabase/serverless', () => ({ Pool: pool }));
import { onRequest } from '../functions/api/[[path]]';
const env = {
  DATABASE_URL: 'synthetic',
  BETTER_AUTH_SECRET: 'synthetic',
  BETTER_AUTH_URL: 'https://example.test',
  GITHUB_CLIENT_ID: 'synthetic',
  GITHUB_CLIENT_SECRET: 'synthetic',
};
function context(path = '/api/session', cookie = '') {
  return {
    request: new Request('https://example.test' + path, { headers: { cookie } }),
    env,
    waitUntil: vi.fn(),
  };
}
describe('anonymous session entry', () => {
  it.each(['', 'theme=dark'])(
    'returns anonymous state without connecting to the database for %s',
    async (cookie) => {
      pool.mockClear();
      const response = await onRequest(context('/api/session', cookie));
      expect(response.status).toBe(200);
      expect(await response.json()).toBeNull();
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(pool).not.toHaveBeenCalled();
    },
  );
  it.each(['better-auth.session_token=untrusted', '__Secure-better-auth.session_token=untrusted'])(
    'verifies cookie-bearing requests instead of trusting %s',
    async (cookie) => {
      await expect(onRequest(context('/api/session', cookie))).rejects.toThrow(
        'Session verification required',
      );
    },
  );
  it('does not bypass authentication for vault requests', async () => {
    await expect(onRequest(context('/api/vault'))).rejects.toThrow('Session verification required');
  });
});
