import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { createTestDatabase } from '../scripts/test-db.mjs';
import { createAuth, type ServerEnv } from '../server/auth';
import { handleApi } from '../server/handler';
import type { PGlite } from '@electric-sql/pglite';
import type { PostgresCursor, PostgresQueryResult } from 'kysely';

let db: PGlite;
let auth: ReturnType<typeof createAuth>;
const env: ServerEnv = {
  DATABASE_URL: 'unused',
  BETTER_AUTH_URL: 'http://localhost:8788',
  BETTER_AUTH_SECRET: 'synthetic-only-secret-with-more-than-32-characters',
  GITHUB_CLIENT_ID: 'synthetic',
  GITHUB_CLIENT_SECRET: 'synthetic',
};
let cookie = '';
function updateCookies(response: Response) {
  const values = new Map(
    cookie
      .split(';')
      .filter(Boolean)
      .map((c) => c.trim().split(/=(.*)/s) as [string, string]),
  );
  for (const entry of response.headers.getSetCookie()) {
    const [name, value] = entry.split(';')[0].split(/=(.*)/s);
    values.set(name, value);
  }
  cookie = [...values].map(([name, value]) => name + '=' + value).join('; ');
}
async function request(
  path: string,
  body?: unknown,
  sessionCookie = cookie,
  origin = 'http://localhost:8788',
) {
  const headers: Record<string, string> = {
    cookie: sessionCookie,
    'cf-connecting-ip': '127.0.0.1',
  };
  if (body !== undefined) {
    headers.origin = origin;
    headers['content-type'] = 'application/json';
  }
  return handleApi(
    new Request('http://localhost:8788/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    db,
    auth,
  );
}
function totp(base32: string) {
  const bits = [...base32.toUpperCase().replace(/=+$/, '')]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', secret).update(counter).digest(),
    offset = digest[digest.length - 1] & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
function testQuery<R>(sql: string, parameters: readonly unknown[]): Promise<PostgresQueryResult<R>>;
function testQuery<R>(cursor: PostgresCursor<R>): PostgresCursor<R>;
function testQuery<R>(
  sql: string | PostgresCursor<R>,
  parameters: readonly unknown[] = [],
): Promise<PostgresQueryResult<R>> | PostgresCursor<R> {
  if (typeof sql !== 'string')
    throw new Error('Cursor streaming is not used by this integration fixture.');
  return db.query<R>(sql, [...parameters]).then((result) => ({
    rows: result.rows,
    rowCount: result.affectedRows ?? result.rows.length,
    command: 'SELECT',
  }));
}
beforeAll(async () => {
  db = await createTestDatabase();
  await db.query(
    `insert into auth_user(id,name,email) values('owner','Owner','owner@example.test')`,
  );
  await db.query(
    `insert into auth_account(id,"userId","accountId","providerId") values('account','owner','8042418','github')`,
  );
  await db.query(`insert into private.owner_allowlist(github_id) values('8042418')`);
  await db.query(
    `insert into auth_session(id,token,"userId","expiresAt") values('initial','synthetic-session-token','owner',now()+interval '1 day')`,
  );
  await db.exec('set role envharbor_app');
  auth = createAuth(
    {
      options: {},
      end: async () => {},
      connect: async () => ({
        query: testQuery,
        release: () => {},
      }),
    },
    env,
  );
  const value = 'synthetic-session-token';
  cookie =
    'better-auth.session_token=' +
    encodeURIComponent(
      value + '.' + createHmac('sha256', env.BETTER_AUTH_SECRET).update(value).digest('base64'),
    );
});
afterAll(async () => {
  await db.close();
});
describe('same-origin API and real MFA integration', () => {
  it('rejects anonymous vault requests', async () => {
    expect((await request('vault', undefined, '')).status).toBe(401);
  });
  it('rejects cross-origin mutations', async () => {
    expect(
      (
        await request(
          'vault',
          { action: 'remove', table: 'projects', id: crypto.randomUUID() },
          cookie,
          'https://attacker.test',
        )
      ).status,
    ).toBe(403);
  });
  it('requires verified MFA after OAuth instead of trusting enrollment', async () => {
    const response = await request('session');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ owner: true, enrolled: false, verified: false });
    expect((await request('vault')).status).toBe(403);
  });
  it('does not expose raw MFA-management or account-linking endpoints', async () => {
    expect((await request('auth/two-factor/disable', {})).status).toBe(404);
    expect((await request('auth/link-social', { provider: 'github' })).status).toBe(404);
  });
  it('enrolls and verifies TOTP, follows session rotation, and grants only that session', async () => {
    const enrollment = await request('mfa/enroll', {});
    expect(enrollment.status).toBe(200);
    updateCookies(enrollment);
    const data = (await enrollment.json()) as { totpURI: string; backupCodes: string[] };
    expect(data.backupCodes.length).toBeGreaterThan(0);
    expect((await request('vault')).status).toBe(403);
    const before = await db.query('select session_id from private.mfa_sessions');
    expect(before.rows).toHaveLength(0);
    const invalid = await request('mfa/verify', { code: 'not-a-code' });
    expect(invalid.status).toBe(401);
    expect((await db.query('select session_id from private.mfa_sessions')).rows).toHaveLength(0);
    const response = await request('mfa/verify', {
      code: totp(new URL(data.totpURI).searchParams.get('secret')!),
    });
    expect(response.status).toBe(200);
    updateCookies(response);
    expect(await (await request('session')).json()).toMatchObject({
      enrolled: true,
      verified: true,
    });
    expect((await request('vault')).status).toBe(200);
    await db.query(
      `insert into auth_session(id,token,"userId","expiresAt") values('new-oauth','new-token','owner',now()+interval '1 day')`,
    );
    const other =
      'better-auth.session_token=' +
      encodeURIComponent(
        'new-token.' +
          createHmac('sha256', env.BETTER_AUTH_SECRET).update('new-token').digest('base64'),
      );
    expect((await request('vault', undefined, other)).status).toBe(403);
  });
  it('rejects plaintext secret fields and unsupported operations', async () => {
    expect(
      (
        await request('vault', {
          action: 'save',
          id: crypto.randomUUID(),
          revision: 0,
          payload: { version: 1, iv: 'AAAA', data: 'AAAA', secret: 'plaintext' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request('vault', {
          action: 'rename',
          table: 'auth_user',
          id: crypto.randomUUID(),
          name: 'attack',
        })
      ).status,
    ).toBe(400);
  });
  it('revokes vault access when signing out', async () => {
    const response = await request('auth/sign-out', {});
    expect(response.status).toBe(200);
    expect((await request('vault')).status).toBe(401);
    expect((await db.query('select session_id from private.mfa_sessions')).rows).toHaveLength(0);
  });
});
