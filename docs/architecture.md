# Architecture

EnvHarbor is a React single-page application served by Cloudflare Pages. The
browser encrypts every environment variable before saving it. A Pages Function
under `/api/*` authenticates the owner and stores the ciphertext in Neon
Postgres, so the server never sees a passphrase, a key, or a variable value.

## Directory layout

| Path                   | Contents                                                                          |
| ---------------------- | --------------------------------------------------------------------------------- |
| `src/components/`      | Screens and dialogs; `ui/` holds the shared UI primitives                         |
| `src/lib/`             | Encryption, backups, data models, the API client, ordering, and helpers           |
| `src/hooks/`           | The idle auto-lock and the unsaved-changes leave warning                          |
| `src/reader/`          | The standalone offline backup reader                                              |
| `functions/api/`       | The Cloudflare Pages Function that serves every `/api/*` request                  |
| `server/`              | Authentication, request handling, and vault operations for that function          |
| `database/migrations/` | Ordered SQL migrations                                                            |
| `public/`              | Files copied as-is, including Cloudflare's `_headers` and `_routes.json`          |
| `scripts/`             | Node scripts: migrations, the reader build, database tests, smoke checks          |
| `tests/`               | Vitest unit tests, Playwright suites in `e2e/` and `production/`, and `postgres/` |

## Request flow

1. `src/main.tsx` renders `App`, and the entry chunk checks the session at
   `/api/session`.
2. `AuthGate` shows GitHub sign-in, authenticator enrollment, or the
   verification step until the session belongs to the owner and has passed MFA.
3. The vault application, a separate chunk, loads the encrypted vault from
   `/api/vault` and shows the unlock screen.
4. After unlocking, the console chunk loads. Every change is encrypted in the
   browser and sent to `/api/vault` as one validated operation.

`public/_routes.json` sends only `/api/*` to the Function; every other path is
a static file or falls back to `index.html`.

## Encryption

- `src/lib/crypto.ts` uses the Web Crypto API. A random 256-bit AES-GCM vault
  key encrypts the variables of each environment, with the vault and
  environment IDs as associated data.
- The vault key is wrapped twice: with a key derived from the master
  passphrase (PBKDF2-SHA-256, 600,000 iterations) and with a random recovery
  key shown once when the vault is created.
- The unwrapped key lives only in memory (`src/lib/vault-memory.ts`). The vault
  locks after five minutes without activity, and locking clears the key and
  every cached query.

## Data model

| Table                       | Contents                                                     |
| --------------------------- | ------------------------------------------------------------ |
| `vaults`                    | The vault profile: wrapped keys and passphrase settings      |
| `projects`, `services`      | Names and saved ordering                                     |
| `environments`              | One encrypted payload per environment, with a revision count |
| `auth_*`                    | better-auth users, sessions, GitHub accounts, and MFA        |
| `private.owner_allowlist`   | The one GitHub account ID allowed to own the vault           |
| `private.mfa_sessions`      | Sessions that passed authenticator verification              |
| `private.schema_migrations` | Applied migrations and their checksums                       |

Application traffic uses the restricted `envharbor_app` role. Row-level
security on every vault table requires the owner's verified session, and
revisions reject saves based on stale data. Migrations run with a separate
owner connection; see [Development](development.md#full-local-setup).

## Authentication

`server/auth.ts` configures [better-auth](https://www.better-auth.com) with
GitHub sign-in and the two-factor plugin for authenticator codes. Sessions last
one day and are stored in Postgres. `server/handler.ts` allows vault access only
when the GitHub account matches `private.owner_allowlist` and the current
session has passed MFA; any other account is refused.

## Backups and the offline reader

- A backup is the encrypted vault exported as a `.envharbor` file. Restoring
  decrypts it in the browser and encrypts it again with the current vault key,
  and only into an empty vault.
- `scripts/build-reader.mjs` bundles `src/reader/` into one self-contained
  `offline-reader.html`. It needs no network access, allows only its own inline
  script by hash, and decrypts a backup with its passphrase or recovery key.
  Each release attaches the reader to its GitHub release.

## Demo mode

With `VITE_DEMO_MODE=true`, `src/lib/demo.ts` seeds sample data in memory and
skips sign-in. Nothing is sent to the API, and reloading resets the data. The
Playwright `e2e` suite runs against it.
