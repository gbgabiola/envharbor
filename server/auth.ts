import { betterAuth } from 'better-auth';
import { twoFactor } from 'better-auth/plugins';
import { Kysely, PostgresDialect } from 'kysely';
import type { PostgresPool } from 'kysely';

export interface ServerEnv {
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
}
export function createAuth(pool: PostgresPool, env: ServerEnv) {
  return betterAuth({
    appName: 'EnvHarbor',
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: { db: new Kysely({ dialect: new PostgresDialect({ pool }) }), type: 'postgres' },
    trustedOrigins: [new URL(env.BETTER_AUTH_URL).origin],
    user: { modelName: 'auth_user' },
    session: { modelName: 'auth_session', expiresIn: 86400, cookieCache: { enabled: false } },
    account: {
      modelName: 'auth_account',
      accountLinking: { enabled: false },
      encryptOAuthTokens: true,
    },
    verification: { modelName: 'auth_verification' },
    socialProviders: {
      github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
    },
    plugins: [
      twoFactor({
        issuer: 'EnvHarbor',
        allowPasswordless: true,
        schema: { twoFactor: { modelName: 'auth_two_factor' } },
      }),
    ],
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'auth_rate_limit',
      window: 60,
      max: 60,
      customRules: {
        '/two-factor/*': { window: 60, max: 5 },
        '/sign-in/social': { window: 60, max: 10 },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    logger: { disabled: true },
  });
}
