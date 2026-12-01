import { ZodError } from 'zod';
import { createAuth, type ServerEnv } from './auth';
import { ApiError, hasMfa, isOwner, vaultRequest, type SqlClient } from './vault';

type Auth = ReturnType<typeof createAuth>;
const publicAuth = new Map([
  ['/api/auth/sign-in/social', 'POST'],
  ['/api/auth/callback/github', 'GET'],
  ['/api/auth/sign-out', 'POST'],
]);
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
function sessionHeaders(request: Request, response: Response) {
  const cookies = new Map(
    (request.headers.get('cookie') ?? '')
      .split(';')
      .map((c) => c.trim().split(/=(.*)/s).slice(0, 2) as [string, string]),
  );
  for (const value of response.headers.getSetCookie()) {
    const [key, content] = value.split(';')[0].split(/=(.*)/s);
    cookies.set(key, content);
  }
  const headers = new Headers(request.headers);
  headers.set('cookie', [...cookies].map(([key, value]) => key + '=' + value).join('; '));
  return headers;
}
export async function handleApi(request: Request, env: ServerEnv, db: SqlClient, auth: Auth) {
  const path = new URL(request.url).pathname;
  try {
    if (!['GET', 'POST'].includes(request.method)) throw new ApiError(405, 'Method not allowed.');
    if (
      request.method === 'POST' &&
      request.headers.get('origin') !== new URL(env.BETTER_AUTH_URL).origin
    )
      throw new ApiError(403, 'Untrusted request origin.');
    if (publicAuth.get(path) === request.method) return await auth.handler(request);
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session && path === '/api/session' && request.method === 'GET') return json(null);
    if (!session) throw new ApiError(401, 'Sign in again.');
    const owner = await isOwner(db, session.user.id);
    if (path === '/api/session' && request.method === 'GET') {
      return json({
        userId: session.user.id,
        owner,
        enrolled: Boolean(session.user.twoFactorEnabled),
        verified: owner && (await hasMfa(db, session.user.id, session.session.id)),
      });
    }
    if (!owner) throw new ApiError(403, 'This account is not the vault owner.');
    if (
      ['/api/mfa/enroll', '/api/mfa/verify', '/api/mfa/recover'].includes(path) &&
      request.method === 'POST'
    ) {
      const endpoint = path.endsWith('/enroll')
        ? 'enable'
        : path.endsWith('/recover')
          ? 'verify-backup-code'
          : 'verify-totp';
      const body = await readJson(request, 2048);
      const allowed =
        endpoint === 'enable'
          ? { method: 'totp' }
          : endpoint === 'verify-totp'
            ? { code: (body as { code?: unknown }).code, trustDevice: false }
            : { code: (body as { code?: unknown }).code, disableSession: false };
      const url = new URL(request.url);
      url.pathname = '/api/auth/two-factor/' + endpoint;
      const response = await auth.handler(
        new Request(url, {
          method: 'POST',
          headers: request.headers,
          body: JSON.stringify(allowed),
        }),
      );
      if (!response.ok) return response;
      if (endpoint !== 'enable') {
        const verified = await auth.api.getSession({ headers: sessionHeaders(request, response) });
        if (!verified || verified.user.id !== session.user.id || !verified.user.twoFactorEnabled)
          throw new ApiError(403, 'MFA verification did not establish a session.');
        await db.query(
          'insert into private.mfa_sessions(session_id) values($1) on conflict do nothing',
          [verified.session.id],
        );
      }
      return response;
    }
    if (path === '/api/vault') {
      if (request.method === 'GET')
        return json(await vaultRequest(db, session.user.id, session.session.id));
      return json(
        await vaultRequest(
          db,
          session.user.id,
          session.session.id,
          await readJson(request, 16_000_000),
        ),
      );
    }
    throw new ApiError(404, 'Endpoint not found.');
  } catch (error) {
    if (error instanceof ApiError) return json({ message: error.message }, error.status);
    if (error instanceof ZodError || error instanceof SyntaxError)
      return json({ message: 'Invalid request.' }, 400);
    return json(
      {
        message:
          'The operation could not be completed. Check your connection and access, then retry.',
      },
      503,
    );
  }
}
async function readJson(request: Request, limit: number): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new ApiError(415, 'Use JSON requests.');
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'A request body is required.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new ApiError(413, 'Request is too large.');
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(data));
}
