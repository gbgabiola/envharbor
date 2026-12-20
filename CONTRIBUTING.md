# Contributing

EnvHarbor is G's personal environment-variable vault, so most changes come
from G. Reports of bugs, accessibility problems, or unclear documentation are
welcome as [issues](https://github.com/gbgabiola/envharbor/issues).

To propose a change:

1. Follow [Development](docs/development.md) to set up the project. Demo mode
   is enough for interface changes.
2. Branch from `main` and keep the change focused.
3. Run `npm run check`, and `npm run test:e2e` and `npm run test:production`
   for UI changes. Changes to `database/` or `server/` also need
   `npm run test:postgres`.
4. Open a pull request with a
   [Conventional Commits](https://www.conventionalcommits.org) title, such as
   `fix(backups): show restore failures`. The title sets the next version; see
   [Releasing](docs/releasing.md).

Database changes go in a new migration in `database/migrations/`; never edit
one that has been applied. Never commit credentials or `.env.local`.

Report security problems privately as described in [SECURITY.md](SECURITY.md).
