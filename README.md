# EnvHarbor

[![EnvHarbor validation](https://github.com/gbgabiola/envharbor/actions/workflows/ci.yml/badge.svg)](https://github.com/gbgabiola/envharbor/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/gbgabiola/envharbor?color=0f766e)](https://github.com/gbgabiola/envharbor/releases/latest)
[![Repo Views](https://hits.sh/github.com/gbgabiola/envharbor.svg?label=Repo%20Views&color=0f766e&logo=github)](https://hits.sh/github.com/gbgabiola/envharbor/)

A personal environment-variable vault with browser encryption, GitHub sign-in,
and authenticator MFA.

[Open EnvHarbor](https://envharbor.pages.dev)

Built with React, TypeScript, Vite, and Tailwind CSS. Variables are encrypted
in the browser before they leave it; Cloudflare Pages Functions store only
ciphertext in Neon Postgres. One GitHub account owns the vault, and an
encrypted backup opens offline in a standalone reader.

## Quick start

Use the Node.js version in `.nvmrc`. Demo mode runs entirely in the browser
with sample data, so it needs no database or sign-in.

```sh
nvm use
npm ci
VITE_DEMO_MODE=true npm run dev
```

Unlock the demo with the passphrase `envharbor demo passphrase`. To run the
full application with Neon and GitHub sign-in, follow
[Development](docs/development.md#full-local-setup).

## Commands

| Command                   | Purpose                                                         |
| ------------------------- | --------------------------------------------------------------- |
| `npm run dev`             | Start the Vite development server at `http://localhost:5173`    |
| `npm run dev:server`      | Build and serve the app with its API at `http://localhost:8788` |
| `npm run check`           | Run formatting, lint, type, and unit checks, then build         |
| `npm run test:e2e`        | Run the Playwright tests against the demo                       |
| `npm run test:production` | Run the Playwright tests against the production build           |

See [Development](docs/development.md) for every script and test.

## Documentation

- [Architecture](docs/architecture.md): structure, encryption, data model, authentication, and the offline reader
- [Development](docs/development.md): setup, scripts, tests, and configuration files
- [Deployment](docs/deployment.md): Cloudflare Pages, secrets, continuous deployment, and headers
- [Releasing](docs/releasing.md): pull requests, CI, Semantic Versioning, and release-please
- [Changelog](CHANGELOG.md), [Contributing](CONTRIBUTING.md), and [Security](SECURITY.md)

## Workflow

Branch from `main`, open a pull request with a
[Conventional Commits](https://www.conventionalcommits.org) title, and use
**Squash and merge** once the checks pass. Every merge to `main` deploys after
validation. release-please turns `fix`, `feat`, and breaking changes into a
release pull request; merging it tags `vX.Y.Z` and publishes the release. See
[Releasing](docs/releasing.md).

## License

[MIT](LICENSE).
