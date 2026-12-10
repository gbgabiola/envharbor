import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const requireCondition = (ok, message) => {
  if (!ok) throw new Error(message);
};
export async function checkDeployment({ origin, version, commit }, request = fetch) {
  const url = new URL(origin);
  requireCondition(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/' &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))),
    'Use an HTTPS origin or localhost.',
  );
  const get = async (path) => {
    let target = new URL(path, url);
    for (let redirects = 0; redirects < 4; redirects++) {
      const response = await request(target, {
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get('location');
      requireCondition(
        location && redirects < 3,
        'Deployment redirect limit exceeded or Location is missing.',
      );
      const next = new URL(location, target);
      requireCondition(
        next.origin === url.origin && !next.username && !next.password,
        'Unexpected cross-origin deployment redirect.',
      );
      target = next;
    }
    throw new Error('Deployment redirect limit exceeded.');
  };
  const meta = await get('/version.json');
  requireCondition(meta.ok, 'Release metadata unavailable.');
  const data = await meta.json();
  requireCondition(
    data.version === version && data.commit === commit,
    'Deployed version or commit does not match the release.',
  );
  const page = await get('/');
  requireCondition(page.ok, 'Sign-in page unavailable.');
  const csp = page.headers.get('content-security-policy') ?? '';
  requireCondition(
    csp.includes("default-src 'self'") &&
      csp.includes("frame-ancestors 'none'") &&
      !csp.includes("'unsafe-eval'"),
    'Unexpected application security policy.',
  );
  requireCondition(
    page.headers.get('x-content-type-options') === 'nosniff' &&
      page.headers.get('referrer-policy') === 'no-referrer',
    'Missing security headers.',
  );
  const html = await page.text();
  requireCondition(html.includes('EnvHarbor'), 'Unexpected application page.');
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(
    (match) => match[1],
  );
  requireCondition(assets.length >= 2, 'Application assets missing.');
  for (const path of assets) {
    const asset = await get(path);
    requireCondition(
      asset.ok && (asset.headers.get('cache-control') ?? '').includes('immutable'),
      'Released asset unavailable or incorrectly cached.',
    );
  }
  const session = await get('/api/session');
  requireCondition(
    session.ok &&
      (await session.json()) === null &&
      (session.headers.get('cache-control') ?? '').includes('no-store'),
    'Anonymous session response is invalid.',
  );
  const vault = await get('/api/vault');
  requireCondition(
    [401, 403].includes(vault.status) &&
      (vault.headers.get('cache-control') ?? '').includes('no-store'),
    'Anonymous vault access was not denied.',
  );
  const reader = await get('/offline-reader.html');
  requireCondition(reader.ok, 'Offline reader unavailable.');
  requireCondition(
    !reader.headers.get('content-security-policy'),
    'The reader response policy conflicts with its self-contained script policy.',
  );
  const text = await reader.text();
  requireCondition(
    text.includes("connect-src 'none'") &&
      text.includes("script-src 'sha256-") &&
      !/<script[^>]+src=|<link[^>]+href=/i.test(text),
    'Offline reader is not self-contained.',
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  let failure;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await checkDeployment({ origin: process.env.SMOKE_ORIGIN, version, commit });
      console.log(
        'Verified deployed release, security headers, anonymous access, assets, and offline reader.',
      );
      failure = null;
      break;
    } catch (error) {
      failure = error;
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
  if (failure) throw failure;
}
