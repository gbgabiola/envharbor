# Deployment

EnvHarbor runs on [Cloudflare Pages](https://developers.cloudflare.com/pages/)
at https://envharbor.pages.dev. `npm run build` writes the static app and the
offline reader to `dist/`, and Pages bundles `functions/` into the API using
`wrangler.jsonc`. Every merge to `main` deploys once it passes validation;
releases version what is already live.

## Cloudflare Pages

Create a **Direct Upload** Pages project and set these production secrets in
its settings:

| Secret                 | Value                                                              |
| ---------------------- | ------------------------------------------------------------------ |
| `DATABASE_URL`         | Pooled Neon connection for the restricted `envharbor_app` role     |
| `BETTER_AUTH_SECRET`   | A stable random secret, for example from `openssl rand -base64 32` |
| `BETTER_AUTH_URL`      | The production origin, `https://envharbor.pages.dev`               |
| `GITHUB_CLIENT_ID`     | A GitHub OAuth App for production                                  |
| `GITHUB_CLIENT_SECRET` | The same OAuth App's secret                                        |

The production OAuth App uses the callback
`https://envharbor.pages.dev/api/auth/callback/github`.

- Keep the migration credential (`DATABASE_ADMIN_URL`) out of Cloudflare; run
  migrations from a trusted machine with `npm run db:migrate`.
- Keep production secrets out of preview deployments.
- Builds use `VITE_DEMO_MODE=false`; the Release workflow sets it explicitly.

## GitHub configuration

| Name                       | Kind     | Purpose                                        |
| -------------------------- | -------- | ---------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`    | Variable | The Cloudflare account that owns the project   |
| `CLOUDFLARE_PAGES_PROJECT` | Variable | The Pages project name, `envharbor`            |
| `CLOUDFLARE_API_TOKEN`     | Secret   | A token allowed to deploy to Cloudflare Pages  |
| `RELEASE_APP_CLIENT_ID`    | Secret   | The release App; see [Releasing](releasing.md) |
| `RELEASE_APP_PRIVATE_KEY`  | Secret   | The release App's private key                  |

The deploy job is skipped when either Cloudflare variable is missing.

## Continuous deployment

On every push to `main`, the **EnvHarbor validation** workflow's `deploy` job
runs after `validate` passes:

1. it builds the pushed commit with demo mode off;
2. deploys `dist/` to the Pages project's production branch with Wrangler;
3. runs the smoke checks against the production URL, trying up to six times,
   five seconds apart, while the deployment propagates. They confirm that the
   site serves this commit's version and build.

Deployments run one at a time and never cancel a running one. If several merges
land while one runs, GitHub keeps only the newest waiting run, which deploys
every change merged before it. When release-please publishes a
release, the Release workflow attaches the matching `offline-reader.html` to
it; the release commit itself deploys like any other merge.

To deploy by hand, build the commit you want and run
`npx wrangler pages deploy dist --project-name=envharbor --branch=main`, then
`SMOKE_ORIGIN=https://envharbor.pages.dev npm run test:smoke` from the same
checkout.

## Headers

`public/_headers` applies to every response from Pages:

| Path                   | Headers                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| All paths              | A strict Content-Security-Policy, `Referrer-Policy: no-referrer`, `X-Content-Type-Options`, `X-Frame-Options`, `Permissions-Policy`, and `Cache-Control: no-store` |
| `/assets/*`            | One-year immutable caching for fingerprinted assets                                                                                                                |
| `/offline-reader.html` | No page policy, so the reader's own inline policy applies                                                                                                          |

The Content-Security-Policy allows scripts only from the site itself, so the
app has no inline scripts. The Pages Function also marks every API response
`no-store`. The production Playwright suite checks the policy, and the smoke
checks verify the deployed headers.

## Database migrations

Run migrations before deploying a release that needs them. `npm run db:migrate`
applies pending files from `database/migrations/` in order, inside one
transaction, and refuses to continue if an applied migration has changed.
Never edit an applied migration; add a new one.

## Backups

The database holds only ciphertext that the owner can decrypt, so database
restores alone don't make the vault readable. Keep encrypted backups and a copy of
`offline-reader.html` outside the app, together with the passphrase or the
recovery key, and test them with the reader.
