import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
export const titlePattern =
  /^(feat|fix|docs|refactor|perf|test|build|ci|chore|style)\([a-z0-9-]+\): [a-z].{0,90}$/;
function check(message) {
  const [title, ...body] = message.trim().split('\n');
  if (!titlePattern.test(title) || !body.some((line) => line.trim()))
    throw new Error('Use <type>(<scope>): <imperative summary> and a concise description/body.');
}
if (process.argv[2] === '--event') {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (event.pull_request) {
    if (!titlePattern.test(event.pull_request.title)) throw new Error('Invalid PR title.');
    if (!event.pull_request.body?.trim()) throw new Error('PR description is required.');
    const range = event.pull_request.base.sha + '..' + event.pull_request.head.sha;
    const hashes = execFileSync('git', ['rev-list', '--no-merges', range], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean);
    for (const hash of hashes)
      check(execFileSync('git', ['show', '-s', '--format=%B', hash], { encoding: 'utf8' }));
  }
} else if (process.argv[2]) check(readFileSync(process.argv[2], 'utf8'));
