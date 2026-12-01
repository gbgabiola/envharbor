// Annotate a new version tag before release-please creates the GitHub Release.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
let prior;
try {
  prior = JSON.parse(git('show', 'HEAD^:package.json')).version;
} catch {
  process.exit(0);
}
if (version === prior || version === '0.0.0') process.exit(0);
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Use a stable semantic version.');
const tag = 'v' + version;
try {
  git('rev-parse', '--verify', 'refs/tags/' + tag);
  process.exit(0);
} catch {
  /* New immutable tag. */
}
let previous;
try {
  previous = git('describe', '--tags', '--abbrev=0', 'HEAD^');
} catch {
  previous = '';
}
const messages = git(
  'log',
  '--no-merges',
  '--format=%s',
  ...(previous ? [previous + '..HEAD'] : ['HEAD']),
).split('\n');
const notes =
  messages
    .filter((s) => /^(feat|fix|perf|refactor)\(/.test(s))
    .map((s) => '• ' + s.replace(/^[^:]+: /, ''))
    .join('\n') || '• Publish the tested EnvHarbor application and offline backup reader.';
mkdirSync('.local', { recursive: true });
writeFileSync('.local/release-notes.txt', notes + '\n');
git('config', 'user.name', 'github-actions[bot]');
git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
git('tag', '-a', tag, '-m', 'chore(release): publish ' + tag, '-m', notes);
git('push', 'origin', 'refs/tags/' + tag);
