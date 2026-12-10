# EnvHarbor

[![Repo Views](https://hits.sh/github.com/gbgabiola/envharbor.svg?label=Repo%20Views&color=0f766e)](https://hits.sh/github.com/gbgabiola/envharbor/)

A personal environment-variable vault with browser encryption, GitHub sign-in, and authenticator MFA.

## Local setup

Requires Node.js **26.13.1**, npm **12.2.3**, and a Neon Postgres database.

```sh
nvm install
nvm use
npm install --global npm@12.2.3
npm ci
cp .env.example .env.local
```

Configure `.env.local` (excluded from Git):

- `DATABASE_ADMIN_URL`: direct database-owner connection, used only for migrations.
- `BETTER_AUTH_SECRET`: generate with `openssl rand -base64 32`; keep it stable.
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: from a GitHub OAuth App with homepage `http://localhost:8788` and callback `http://localhost:8788/api/auth/callback/github`.
- `BETTER_AUTH_URL=http://localhost:8788`.
- `OWNER_GITHUB_ID`: your numeric account ID from `gh api user --jq .id`.

Apply migrations, set a password for the restricted runtime role in Neon's SQL editor, then set `DATABASE_URL` to its pooled connection:

```sh
npm run db:migrate
```

```sql
alter role envharbor_app login password 'YOUR-RANDOM-RUNTIME-PASSWORD';
```

```sh
npm run dev:server
```

Open `http://localhost:8788`. Save both the account recovery codes and the vault's separate recovery key and encrypted backup. Credentials stay server-side; never prefix them with `VITE_` or use the database-owner role for application traffic.

## Essential commands

- `npm run check`: formatting, linting, types, application tests, and production build.
- `npm run test:e2e` and `npm run test:production`: browser and accessibility checks; install Chromium with `npx playwright install chromium`.
- `npm run test:postgres`: concurrent database checks in a disposable local cluster. Requires PostgreSQL binaries on PATH, or `TEST_DATABASE_URL` pointing to an empty localhost database named `envharbor_test`.
- `SMOKE_ORIGIN=https://envharbor.pages.dev npm run test:smoke`: verify the release checked out locally against its deployment.

## Deployment

Use a Cloudflare Pages Direct Upload project. Set production secrets `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID`, and `GITHUB_CLIENT_SECRET`. Use the production origin for `BETTER_AUTH_URL` and the OAuth callback `https://envharbor.pages.dev/api/auth/callback/github`.

For GitHub deployment, configure repository variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT`, plus secret `CLOUDFLARE_API_TOKEN` with Pages deployment permissions. Keep migration credentials out of Cloudflare, production secrets out of previews, and `VITE_DEMO_MODE=false` in production.

`npm run build` produces `dist/`; Pages also bundles `functions/` using `wrangler.jsonc`. Keep a downloaded `offline-reader.html` with encrypted backups.

[MIT License](LICENSE) © 2026 gbgabiola.
