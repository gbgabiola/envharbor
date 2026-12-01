# EnvHarbor

A personal environment-variable vault built with React, TypeScript, Tailwind CSS, and Supabase.

## Local setup

Requires Node.js **26.13.1** and npm **12.2.3**.

```sh
nvm install
nvm use
npm install --global npm@12.2.3
npm ci
cp .env.example .env
```

Set the following values in `.env`:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_replace_me
VITE_DEMO_MODE=false
```

Use the browser-safe **publishable key**, never a secret or service-role key.

```sh
npm run dev
```

Open the local URL printed by Vite. Access stays disabled until Supabase is configured.

To preview with synthetic, memory-only data instead:

```sh
VITE_DEMO_MODE=true npm run dev
```

Demo passphrase: `envharbor demo passphrase`. Demo changes disappear on reload. Do not enter real credentials.

## Supabase setup

1. Create a dedicated Supabase project with an available free slot.
2. Apply the SQL in `supabase/migrations/` in timestamp order using the SQL editor.
3. Create a GitHub OAuth App with callback URL `https://<project-ref>.supabase.co/auth/v1/callback`. Enable the GitHub provider in Supabase Auth and enter its client ID and secret there.
4. Set the Supabase Auth site URL to the application origin and allow the exact local and production redirect URLs.
5. Enable TOTP enrollment and verification in Supabase Auth. Sign in to EnvHarbor and set up your authenticator.
6. Copy your Supabase user UUID from the access screen or Auth dashboard and provision it in the SQL editor:

```sql
insert into private.owner_allowlist (user_id)
values ('YOUR-SUPABASE-USER-UUID');
```

7. Sign in again, create a master passphrase, save the recovery key separately, and download the initial encrypted backup.

For local Supabase development, `supabase/config.jsonc` contains the service configuration. Enable its GitHub provider after supplying `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET` in your local environment.

## Validation

```sh
npm run format
npm run check
npx playwright install chromium
npm run test:e2e
```

Database tests use an isolated PostgreSQL engine and do not modify hosted data. Verify hosted GitHub login, MFA, access policies, and backup restoration before storing real credentials.

## Deployment setup

Create a Cloudflare Pages **Direct Upload** project and configure these GitHub repository variables:

| Variable                        | Value                          |
| ------------------------------- | ------------------------------ |
| `CLOUDFLARE_ACCOUNT_ID`         | Target Cloudflare account      |
| `CLOUDFLARE_PAGES_PROJECT`      | Pages project name             |
| `VITE_SUPABASE_URL`             | Dedicated Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable key   |

Add `CLOUDFLARE_API_TOKEN` as a repository secret with Pages deployment permissions. Keep `VITE_DEMO_MODE=false` in production. The deployment workflow uses the `production` environment.

`npm run build` generates `dist/`, including `offline-reader.html`. Keep a downloaded copy of the reader with your encrypted backups so they remain accessible during a backend outage.
