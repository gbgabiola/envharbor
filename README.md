# EnvHarbor

A personal, browser-encrypted environment-variable vault with React, TypeScript, Tailwind CSS, Neon Postgres, and Better Auth.

## Setup

Requires Node.js **26.13.1** and npm **12.2.3**.

```sh
nvm install
nvm use
npm install --global npm@12.2.3
npm ci
cp .env.example .dev.vars
```

1. Create a Neon Postgres project. Keep its direct database-owner connection in `DATABASE_ADMIN_URL` for migrations.
2. Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. Keep it stable; it encrypts authenticator secrets.
3. Create a GitHub OAuth App named `EnvHarbor (Local)`. Locally, use homepage `http://localhost:8788` and callback `http://localhost:8788/api/auth/callback/github`. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
4. Set `BETTER_AUTH_URL=http://localhost:8788` and `OWNER_GITHUB_ID` to your numeric GitHub account ID (`gh api user --jq .id`).
5. Apply migrations and provision owner access:

```sh
npm run db:migrate
```

6. In the Neon SQL editor, give the restricted runtime role a random password:

```sql
alter role envharbor_app login password 'YOUR-RANDOM-RUNTIME-PASSWORD';
```

Set `DATABASE_URL` to a pooled Neon connection using `envharbor_app` and that password. Never use the database-owner role for application traffic. Database and OAuth credentials stay on the server; none use a `VITE_` prefix.

```sh
npm run dev:server
```

Open `http://localhost:8788`. Sign in with GitHub, enroll an authenticator, save your account recovery codes, then create the vault and save its separate recovery key and encrypted backup.

For a UI preview with synthetic, memory-only data:

```sh
VITE_DEMO_MODE=true npm run dev
```

Demo passphrase: `envharbor demo passphrase`. Changes disappear on reload.

## Cloudflare Pages

Create a Pages Direct Upload project. Set its production runtime secrets to `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID`, and `GITHUB_CLIENT_SECRET`. Use the production origin for `BETTER_AUTH_URL` and a separate GitHub OAuth App named `EnvHarbor` with callback `https://envharbor.pages.dev/api/auth/callback/github`. The callback URL is the redirect URI. Keep access-token expiration enabled; leave Device Flow and wildcard matching disabled.

Keep `DATABASE_ADMIN_URL` and `OWNER_GITHUB_ID` in local migration tooling only. Do not attach production secrets to preview deployments. Set GitHub repository variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT`, and the secret `CLOUDFLARE_API_TOKEN` with Pages deployment permissions. Keep `VITE_DEMO_MODE=false` in production.

`npm run build` creates `dist/`; Pages deployment also bundles `functions/` with the Node compatibility settings in `wrangler.jsonc`.

Download `offline-reader.html` with your encrypted backups so they remain readable without the backend.
