# Releasing

The repository follows [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow)
and [Semantic Versioning](https://semver.org). Versions are set by
[release-please](https://github.com/googleapis/release-please) from pull
request titles; nothing is versioned by hand.

## Pull requests

1. Branch from `main` with a short, descriptive name such as
   `fix/backup-restore-errors` or `docs/deployment-guide`.
2. Open a pull request to `main` with a
   [Conventional Commits](https://www.conventionalcommits.org) title, such as
   `fix(backups): show restore failures`. The **Pull request** workflow rejects
   other titles.
3. Wait for the required `validate` and `title` checks.
4. Merge with **Squash and merge**. The pull request title and description
   become the single commit on `main`, and GitHub deletes the branch.

The `Protect main` ruleset enforces this on the default branch, with no bypass:
changes reach `main` only through a pull request, squash merging is the only
allowed method, history stays linear, the `validate` and `title` checks must
pass, and force pushes and deletion are blocked. Branches don't need to be up
to date with `main` before merging.

## Continuous integration

The **EnvHarbor validation** workflow (`ci.yml`) runs on every pull request and
push to `main`. It installs dependencies, then runs formatting, lint, type
checks, the unit tests, and the build (`npm run check`), the PostgreSQL tests
against a service container, a Pages Function build, and both Playwright
suites. Its `validate` job is the required check. On pushes to `main`, its
`deploy` job then deploys the commit; see
[Deployment](deployment.md#continuous-deployment).

## Versions

The squash commit title decides the next version:

| Title                                                                         | Release           | Example       |
| ----------------------------------------------------------------------------- | ----------------- | ------------- |
| `fix:` or `perf:`                                                             | Patch             | 0.8.1 → 0.8.2 |
| `feat:`                                                                       | Minor             | 0.8.1 → 0.9.0 |
| `!` after the type, or a `BREAKING CHANGE:` footer                            | Major             | 0.8.1 → 1.0.0 |
| `docs:`, `chore:`, `ci:`, `build:`, `refactor:`, `test:`, `style:`, `revert:` | None on their own | —             |

## Release flow

1. After each merge to `main`, the **Release** workflow runs release-please.
   When there are releasable changes, it opens or updates a pull request titled
   `chore(main): release X.Y.Z`, which bumps `package.json`,
   `package-lock.json`, and `.release-please-manifest.json` and adds the
   entries to `CHANGELOG.md`.
2. release-please acts as the **gbgabiola-release** GitHub App, so the release
   pull request is opened by `gbgabiola-release[bot]` and runs the required
   checks like any other pull request. Pull requests opened with the default
   workflow token wouldn't trigger them.
3. Review the release pull request and merge it with **Squash and merge**.
4. release-please tags the merge commit `vX.Y.Z` and publishes a GitHub
   release with the same notes.
5. The workflow attaches the offline reader built from the tag to the release.
   Like every merge to `main`, the release commit deploys to Cloudflare Pages;
   see [Deployment](deployment.md#continuous-deployment).

Every merge already deploys, so keep the release pull request short-lived:
merge it once its checks pass after the last `feat`, `fix`, or `perf` change of
a session. Check the proposed version first; tags can't be changed once
published, and a major version needs a deliberate decision.

The App's credentials are the `RELEASE_APP_CLIENT_ID` and
`RELEASE_APP_PRIVATE_KEY` repository secrets. A private key belongs to the App,
not to one repository: any of its keys can create tokens for every repository
the App is installed on. Keep it only in these secrets, and if it leaks, delete
it in the App settings and replace the secret with a new key.

Don't edit versions, `CHANGELOG.md`, the manifest, or tags by hand. For a
deliberate version jump, set `release-as` in `release-please-config.json` for
one release and remove it afterwards.

## Release files

| File                            | Role                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `.github/workflows/release.yml` | Runs release-please with the release App token and attaches the offline reader |
| `release-please-config.json`    | Release type `node` and tags without a component                               |
| `.release-please-manifest.json` | The last released version; release-please reads and updates it                 |
| `CHANGELOG.md`                  | Release notes; entries before 0.8.2 come from the GitHub releases              |

## Dependencies

Dependabot opens one grouped pull request a month for npm and one for GitHub
Actions, with minor and patch updates only. Major updates are done by hand in
their own pull requests. Third-party actions are pinned to a full commit SHA.

- `allowScripts` in `package.json` lets only `esbuild` and `workerd` run
  install scripts. Update the pinned versions there when those packages change.
- `overrides` raises `ws` to 8.23.1, the version the database scripts use,
  because `miniflare`, a Wrangler dependency, pins 8.21.0. Remove the override
  once `npm ls ws` shows Wrangler resolving 8.23.1 or later on its own.
