# Development

## Setup

Use the Node.js version in `.nvmrc`; `package.json` accepts any Node.js 26
release.

```sh
nvm use
npm ci
```

For interface work, demo mode needs nothing else:

```sh
VITE_DEMO_MODE=true npm run dev
```

The development server runs at `http://localhost:5173`. Unlock the demo with
`envharbor demo passphrase`; its data lives in memory and resets on reload.

## Full local setup

The full application needs a [Neon](https://neon.tech) Postgres database and a
GitHub OAuth App.

1. Copy the example environment file. `.env.local` is ignored by Git.

   ```sh
   cp .env.example .env.local
   ```

2. Fill in `.env.local`:

   | Variable               | Value                                                                                   |
   | ---------------------- | --------------------------------------------------------------------------------------- |
   | `DATABASE_ADMIN_URL`   | Direct database-owner connection, used only by `npm run db:migrate`                     |
   | `DATABASE_URL`         | Pooled connection for the `envharbor_app` role, set after step 4                        |
   | `BETTER_AUTH_SECRET`   | Output of `openssl rand -base64 32`; keep it stable                                     |
   | `BETTER_AUTH_URL`      | `http://localhost:8788`                                                                 |
   | `GITHUB_CLIENT_ID`     | From a GitHub OAuth App with homepage `http://localhost:8788`                           |
   | `GITHUB_CLIENT_SECRET` | From the same OAuth App, with callback `http://localhost:8788/api/auth/callback/github` |
   | `OWNER_GITHUB_ID`      | Your numeric GitHub account ID, from `gh api user --jq .id`                             |
   | `VITE_DEMO_MODE`       | `false`                                                                                 |

3. Apply the migrations. They also record `OWNER_GITHUB_ID` as the vault owner.

   ```sh
   npm run db:migrate
   ```

4. In Neon's SQL editor, give the restricted runtime role a password, then set
   `DATABASE_URL` to its pooled connection string:

   ```sql
   alter role envharbor_app login password 'YOUR-RANDOM-RUNTIME-PASSWORD';
   ```

5. Build and serve the app with its API:

   ```sh
   npm run dev:server
   ```

Open `http://localhost:8788`, sign in with GitHub, enroll an authenticator, and
create the vault. Save the account recovery codes, the vault's recovery key,
and an encrypted backup.

Keep credentials server-side: never prefix them with `VITE_`, which exposes a
variable to the browser bundle, and never use the database-owner role for
application traffic.

## Scripts

| Script                    | Purpose                                                              |
| ------------------------- | -------------------------------------------------------------------- |
| `npm run dev`             | Build the offline reader, then start the Vite development server     |
| `npm run dev:server`      | Build, then serve `dist/` and the Pages Function with Wrangler       |
| `npm run build`           | Type-check, build the app into `dist/`, and build the offline reader |
| `npm run preview`         | Serve `dist/` with Vite                                              |
| `npm run check`           | Run formatting, lint, type, and unit checks, then build              |
| `npm run lint`            | Lint with ESLint                                                     |
| `npm run format`          | Format files with Prettier                                           |
| `npm run format:check`    | Check formatting without changing files                              |
| `npm run typecheck`       | Type-check with `tsc -b`                                             |
| `npm test`                | Run the Vitest unit tests                                            |
| `npm run test:watch`      | Run the unit tests in watch mode                                     |
| `npm run test:postgres`   | Run the concurrency tests against a real PostgreSQL server           |
| `npm run test:e2e`        | Run the Playwright tests against the demo                            |
| `npm run test:production` | Run the Playwright tests against the production build                |
| `npm run test:smoke`      | Check a deployment of the checked-out release                        |
| `npm run build:server`    | Bundle the Pages Function into `.local/functions` to check it builds |
| `npm run db:migrate`      | Apply pending migrations with `DATABASE_ADMIN_URL` from `.env.local` |

## Testing

CI runs every check below except the smoke checks on each pull request; see
[Releasing](releasing.md#continuous-integration).

- **Unit tests** (`tests/*.test.*`) use Vitest, with jsdom for component tests.
  Database tests apply the migrations to an in-memory
  [PGlite](https://pglite.dev) database through `scripts/test-db.mjs`.
- **PostgreSQL tests** (`tests/postgres/`) check concurrent saves, concurrent
  ordering, and expired sessions against a real server and its row-level
  security. `npm run test:postgres` starts a disposable cluster
  when the PostgreSQL binaries are on `PATH`; otherwise set `TEST_DATABASE_URL`
  to an empty localhost database named `envharbor_test`.
- **Browser tests** use Playwright in Chromium. Install it once with
  `npx playwright install chromium`.
  - `tests/e2e/` runs against the demo on port 4173 and covers the main
    workflows, layouts, and keyboard navigation.
  - `tests/production/` runs against `npm run preview` on port 4174 with a
    mocked API. It covers accessibility with axe, the deployed
    Content-Security-Policy, loading order, reliability, and the offline
    reader. Run `npm run build` first.
- **Smoke checks** (`scripts/smoke-release.mjs`) verify a deployment's version
  and commit, security headers, cached assets, anonymous API responses, and the
  offline reader:

  ```sh
  SMOKE_ORIGIN=https://envharbor.pages.dev npm run test:smoke
  ```

## Formatting and linting

Prettier formats the repository with single quotes and a 100-character line
width. It skips files listed in `.gitignore`, the lockfile, and the files
release-please writes. ESLint uses the recommended JavaScript and TypeScript
rules, plus the React hooks rules for `src/`.

## Configuration files

| File                              | Purpose                                                               |
| --------------------------------- | --------------------------------------------------------------------- |
| `.nvmrc`                          | Node.js version for local work and CI                                 |
| `.npmrc`                          | Saves exact dependency versions                                       |
| `.env.example`                    | Template for `.env.local`                                             |
| `index.html`                      | The single page that loads `src/main.tsx`                             |
| `vite.config.ts`                  | React and Tailwind plugins, and the version and commit build metadata |
| `tsconfig.json`                   | Strict TypeScript settings for the app, server, and tests             |
| `eslint.config.js`                | Lint rules and ignored build output                                   |
| `.prettierrc.json`                | Formatting rules                                                      |
| `.prettierignore`                 | Files Prettier leaves alone                                           |
| `vitest.config.ts`                | Unit test files, timeouts, and build constants                        |
| `vitest.postgres.config.ts`       | PostgreSQL test files and timeouts                                    |
| `playwright.config.ts`            | Browser tests against the demo server                                 |
| `playwright.production.config.ts` | Browser tests against the production build                            |
| `wrangler.jsonc`                  | Cloudflare Pages output directory and compatibility settings          |
| `public/_headers`                 | Security and caching headers                                          |
| `public/_routes.json`             | Paths handled by the Pages Function                                   |
| `release-please-config.json`      | How release-please versions and tags releases                         |
| `.release-please-manifest.json`   | The current released version, updated by release-please               |
| `.github/dependabot.yml`          | Monthly npm and GitHub Actions update pull requests                   |
| `.github/workflows/`              | Validation and deployment, pull request title, and release workflows  |
