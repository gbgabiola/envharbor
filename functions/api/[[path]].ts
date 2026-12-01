import { Pool } from '@neondatabase/serverless';
import { createAuth, type ServerEnv } from '../../server/auth';
import { handleApi, json } from '../../server/handler';

export const onRequest = async (context: {
  request: Request;
  env: ServerEnv;
  waitUntil(promise: Promise<unknown>): void;
}) => {
  // A missing session cookie proves only that this request is anonymous; no vault access is granted.
  if (
    context.request.method === 'GET' &&
    new URL(context.request.url).pathname === '/api/session' &&
    !/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(
      context.request.headers.get('cookie') ?? '',
    )
  )
    return json(null);
  const env = context.env;
  if (
    !env.DATABASE_URL ||
    !env.BETTER_AUTH_SECRET ||
    !env.BETTER_AUTH_URL ||
    !env.GITHUB_CLIENT_ID ||
    !env.GITHUB_CLIENT_SECRET
  )
    return json(
      { message: 'Configure the Neon database and GitHub sign-in before opening the vault.' },
      503,
    );
  // Construct and close the WebSocket pool within a single Cloudflare request.
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 2,
    connectionTimeoutMillis: 8000,
  });
  pool.on('error', () => {
    // Active query failures reject their promises; idle sockets may close during isolate teardown.
  });
  const client = await pool.connect().catch(() => null);
  if (!client) {
    context.waitUntil(pool.end());
    return json(
      { message: 'The database is unavailable. Retry or open the offline backup reader.' },
      503,
    );
  }
  try {
    const response = await handleApi(
      context.request,
      env,
      client,
      createAuth(
        { options: pool.options, connect: () => pool.connect(), end: () => pool.end() },
        env,
      ),
    );
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } finally {
    client.release();
    context.waitUntil(pool.end());
  }
};
