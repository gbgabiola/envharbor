import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { isTrustedReleasePullRequest } from './release-automation.mjs';
export const titlePattern =
  /^(feat|fix|docs|refactor|perf|test|build|ci|chore|style)\([a-z0-9-]+\): [a-z].{0,90}$/;
function check(message, generatedReleaseTitle) {
  const [title, ...body] = message.trim().split('\n');
  // release-please emits a subject-only branch commit. Its reviewed PR description
  // is retained as the squash body; ordinary commits must still have descriptions.
  const generatedRelease = generatedReleaseTitle && title === generatedReleaseTitle;
  if (!titlePattern.test(title) || (!generatedRelease && !body.some((line) => line.trim())))
    throw new Error('Use <type>(<scope>): <imperative summary> and a concise description/body.');
}
if (process.argv[2] === '--event') {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (event.pull_request) {
    const pr = event.pull_request;
    if (!titlePattern.test(pr.title)) throw new Error('Invalid PR title.');
    if (!pr.body?.trim()) throw new Error('PR description is required.');
    const generatedReleaseTitle = isTrustedReleasePullRequest(
      pr,
      process.env.GITHUB_REPOSITORY ?? '',
      false,
    )
      ? pr.title
      : undefined;
    const range = pr.base.sha + '..' + pr.head.sha;
    const hashes = execFileSync('git', ['rev-list', '--no-merges', range], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean);
    for (const hash of hashes)
      check(
        execFileSync('git', ['show', '-s', '--format=%B', hash], { encoding: 'utf8' }),
        generatedReleaseTitle,
      );
  }
} else if (process.argv[2]) check(readFileSync(process.argv[2], 'utf8'));
