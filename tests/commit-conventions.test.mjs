import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
let directory, base;
const script = fileURLToPath(new URL('../scripts/check-commit.mjs', import.meta.url));
const git = (...args) =>
  execFileSync('git', args, {
    cwd: directory,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'envharbor-conventions-'));
  git('init', '-b', 'main');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-m',
    'chore(repo): establish setup',
    '-m',
    'Create a test baseline.',
  );
  base = git('rev-parse', 'HEAD');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-m',
    'chore(release): release v0.1.0',
  );
});
afterAll(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
});
function eventFile(user, branch) {
  const path = join(directory, 'event.json');
  writeFileSync(
    path,
    JSON.stringify({
      pull_request: {
        state: 'open',
        draft: false,
        title: 'chore(release): release v0.1.0',
        body: '• Update the application version.',
        user,
        base: { ref: 'main', sha: base, repo: { full_name: 'gbgabiola/envharbor' } },
        head: {
          ref: branch,
          sha: git('rev-parse', 'HEAD'),
          repo: { full_name: 'gbgabiola/envharbor' },
        },
        labels: [],
      },
    }),
  );
  return path;
}
function run(path) {
  return execFileSync(process.execPath, [script, '--event'], {
    cwd: directory,
    env: { ...process.env, GITHUB_EVENT_PATH: path, GITHUB_REPOSITORY: 'gbgabiola/envharbor' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
describe('generated release commit convention', () => {
  it('uses the PR description for a trusted subject-only release branch commit', () => {
    expect(() =>
      run(
        eventFile(
          { login: 'github-actions[bot]', id: 41898282, type: 'Bot' },
          'release-please--branches--main--components--envharbor',
        ),
      ),
    ).not.toThrow();
  });
  it('continues requiring descriptions on human commits', () => {
    expect(() =>
      run(
        eventFile(
          { login: 'contributor', id: 1, type: 'User' },
          'release-please--branches--main--components--envharbor',
        ),
      ),
    ).toThrow();
  });
  it('does not grant an exception to ordinary bot branches', () => {
    expect(() =>
      run(
        eventFile(
          { login: 'github-actions[bot]', id: 41898282, type: 'Bot' },
          'feat/ordinary-change',
        ),
      ),
    ).toThrow();
  });
});
