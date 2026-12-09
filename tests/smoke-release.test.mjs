import { expect, it, vi } from 'vitest';
import { checkDeployment } from '../scripts/smoke-release.mjs';
const expected = { origin: 'https://envharbor.example', version: '0.8.0', commit: 'a'.repeat(40) };
function server(override = () => undefined) {
  return vi.fn(async (url) => {
    const path = new URL(url).pathname,
      changed = override(path);
    if (changed) return changed;
    if (path === '/version.json')
      return Response.json({ version: expected.version, commit: expected.commit });
    if (path === '/')
      return new Response(
        '<title>EnvHarbor</title><script src="/assets/main.js"></script><link href="/assets/main.css">',
        {
          headers: {
            'content-security-policy':
              "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
            'x-content-type-options': 'nosniff',
            'referrer-policy': 'no-referrer',
          },
        },
      );
    if (path.startsWith('/assets/'))
      return new Response('bundled asset', {
        headers: { 'cache-control': 'public, max-age=31536000, immutable' },
      });
    if (path === '/api/session')
      return Response.json(null, { headers: { 'cache-control': 'no-store' } });
    if (path === '/api/vault')
      return Response.json(
        { error: 'Sign in again' },
        { status: 401, headers: { 'cache-control': 'no-store' } },
      );
    if (path === '/offline-reader.html')
      return new Response("connect-src 'none'; script-src 'sha256-placeholder'");
    throw new Error('Unexpected path');
  });
}
it('checks the expected deployment and only anonymous endpoints', async () => {
  const request = server();
  await checkDeployment(expected, request);
  expect(request.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    '/version.json',
    '/',
    '/assets/main.js',
    '/assets/main.css',
    '/api/session',
    '/api/vault',
    '/offline-reader.html',
  ]);
});
it('rejects a mismatched deployed commit', async () => {
  await expect(
    checkDeployment(
      expected,
      server((path) =>
        path === '/version.json'
          ? Response.json({ version: expected.version, commit: 'b'.repeat(40) })
          : undefined,
      ),
    ),
  ).rejects.toThrow('commit');
});
it('rejects unexpected anonymous vault access', async () => {
  await expect(
    checkDeployment(
      expected,
      server((path) => (path === '/api/vault' ? Response.json({ profile: {} }) : undefined)),
    ),
  ).rejects.toThrow('Anonymous vault');
});
it('rejects a reader that depends on external scripts', async () => {
  await expect(
    checkDeployment(
      expected,
      server((path) =>
        path === '/offline-reader.html'
          ? new Response('<script src="https://example.invalid/script.js"></script>')
          : undefined,
      ),
    ),
  ).rejects.toThrow('self-contained');
});

it('follows a bounded same-origin HTML canonicalization redirect', async () => {
  const request = server((path) => {
    if (path === '/offline-reader.html')
      return new Response(null, { status: 308, headers: { location: '/offline-reader' } });
    if (path === '/offline-reader')
      return new Response("connect-src 'none'; script-src 'sha256-placeholder'");
  });
  await expect(checkDeployment(expected, request)).resolves.toBeUndefined();
  expect(request.mock.calls.at(-1)[0].pathname).toBe('/offline-reader');
});
it('does not follow cross-origin redirects', async () => {
  const request = server((path) =>
    path === '/version.json'
      ? new Response(null, {
          status: 302,
          headers: { location: 'https://other.example/version.json' },
        })
      : undefined,
  );
  await expect(checkDeployment(expected, request)).rejects.toThrow('cross-origin');
  expect(request).toHaveBeenCalledOnce();
});
it('rejects redirect loops', async () => {
  const request = server((path) =>
    path === '/version.json'
      ? new Response(null, { status: 308, headers: { location: '/version.json' } })
      : undefined,
  );
  await expect(checkDeployment(expected, request)).rejects.toThrow('redirect limit');
  expect(request).toHaveBeenCalledTimes(4);
});
it('rejects an HTTP reader policy that blocks its self-contained script', async () => {
  const request = server((path) =>
    path === '/offline-reader.html'
      ? new Response("connect-src 'none'; script-src 'sha256-placeholder'", {
          headers: { 'content-security-policy': "script-src 'self'" },
        })
      : undefined,
  );
  await expect(checkDeployment(expected, request)).rejects.toThrow('reader response policy');
});
