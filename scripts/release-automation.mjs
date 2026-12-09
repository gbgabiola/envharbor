import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

export const releaseBranches = new Set([
  'release-please--branches--main--components--envharbor',
  'release-please--branches--main',
]);
const releaseTitle = /^chore\(release\): release v(\d+\.\d+\.\d+)$/;
const allowedFiles = ['.release-please-manifest.json', 'package-lock.json', 'package.json'];
const shaPattern = /^[a-f0-9]{40}$/;
const sameRepo = (value, repository) =>
  typeof value === 'string' && value.toLowerCase() === repository.toLowerCase();

export function isTrustedReleasePullRequest(pr, repository, requirePending = true) {
  return Boolean(
    pr &&
    pr.state === 'open' &&
    pr.draft === false &&
    pr.user?.login === 'github-actions[bot]' &&
    pr.user?.id === 41898282 &&
    pr.user?.type === 'Bot' &&
    pr.base?.ref === 'main' &&
    sameRepo(pr.base?.repo?.full_name, repository) &&
    sameRepo(pr.head?.repo?.full_name, repository) &&
    releaseBranches.has(pr.head?.ref) &&
    releaseTitle.test(pr.title ?? '') &&
    (!requirePending || pr.labels?.some((label) => label.name === 'autorelease: pending')),
  );
}
function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}
function normalizedVersion(value) {
  requireCondition(
    typeof value === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value),
    'Invalid release version.',
  );
  return value.split('.').map(BigInt);
}
function newerVersion(version, previous) {
  const next = normalizedVersion(version),
    prior = normalizedVersion(previous);
  for (let index = 0; index < 3; index++) {
    if (next[index] !== prior[index]) return next[index] > prior[index];
  }
  return false;
}
export function validateReleaseDocuments(base, head, title) {
  const version = releaseTitle.exec(title)?.[1];
  requireCondition(
    version && newerVersion(version, base['package.json'].version),
    'Release version must increase.',
  );
  requireCondition(
    head['package.json'].version === version &&
      head['package-lock.json'].version === version &&
      head['package-lock.json'].packages?.['']?.version === version &&
      head['.release-please-manifest.json']['.'] === version,
    'Release versions do not match.',
  );
  requireCondition(
    base['package-lock.json'].version === base['package.json'].version &&
      base['package-lock.json'].packages?.['']?.version === base['package.json'].version &&
      base['.release-please-manifest.json']['.'] === base['package.json'].version,
    'Base release versions do not match.',
  );
  const normalized = structuredClone(head);
  normalized['package.json'].version = base['package.json'].version;
  normalized['package-lock.json'].version = base['package-lock.json'].version;
  normalized['package-lock.json'].packages[''].version =
    base['package-lock.json'].packages[''].version;
  normalized['.release-please-manifest.json']['.'] = base['.release-please-manifest.json']['.'];
  requireCondition(
    isDeepStrictEqual(normalized, base),
    'Release PR may change version fields only.',
  );
  return version;
}
export async function inspectRelease(
  api,
  repository,
  number,
  expected = {},
  { allowStale = false } = {},
) {
  requireCondition(
    Number.isSafeInteger(Number(number)) && Number(number) > 0,
    'Invalid PR number.',
  );
  const root = '/repos/' + repository;
  const pr = await api('GET', root + '/pulls/' + number);
  requireCondition(
    isTrustedReleasePullRequest(pr, repository),
    'PR is not a trusted release-please PR.',
  );
  requireCondition(
    typeof pr.body === 'string' && pr.body.trim(),
    'Release PR description is required.',
  );
  requireCondition(
    shaPattern.test(pr.head.sha) && shaPattern.test(pr.base.sha),
    'Invalid PR commit.',
  );
  if (expected.head)
    requireCondition(pr.head.sha === expected.head, 'Release PR changed after validation.');
  const main = await api('GET', root + '/git/ref/heads/main');
  const baseSha = main.object.sha;
  requireCondition(shaPattern.test(baseSha), 'Invalid main commit.');
  if (expected.base)
    requireCondition(
      baseSha === expected.base,
      'Main changed after validation; retry the Release workflow.',
    );
  const comparison = await api('GET', root + '/compare/' + baseSha + '...' + pr.head.sha);
  const mergeBase = comparison.merge_base_commit?.sha;
  requireCondition(
    shaPattern.test(mergeBase ?? '') &&
      Number.isSafeInteger(comparison.behind_by) &&
      comparison.behind_by >= 0 &&
      comparison.ahead_by > 0,
    'Invalid release comparison.',
  );
  const stale = comparison.behind_by > 0 || mergeBase !== baseSha;
  requireCondition(allowStale || !stale, 'Release PR must be based on the current main commit.');
  requireCondition(pr.changed_files === allowedFiles.length, 'Unexpected files in release PR.');
  const files = await api('GET', root + '/pulls/' + number + '/files?per_page=100');
  requireCondition(
    Array.isArray(files) &&
      files.length === allowedFiles.length &&
      files.every((file) => allowedFiles.includes(file.filename) && file.status === 'modified') &&
      new Set(files.map((file) => file.filename)).size === allowedFiles.length,
    'Unexpected release file changes.',
  );
  const documents = async (ref) =>
    Object.fromEntries(
      await Promise.all(
        allowedFiles.map(async (file) => {
          const data = await api('GET', root + '/contents/' + file + '?ref=' + ref);
          requireCondition(
            data.encoding === 'base64' && data.type === 'file' && data.size <= 1_000_000,
            'Invalid release document.',
          );
          return [file, JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'))];
        }),
      ),
    );
  const [base, head] = await Promise.all([documents(mergeBase), documents(pr.head.sha)]);
  const version = validateReleaseDocuments(base, head, pr.title);
  return {
    number: Number(number),
    head: pr.head.sha,
    base: baseSha,
    stale,
    version,
    branch: pr.head.ref,
    title: pr.title,
    body: pr.body,
  };
}
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
export async function selectRelease(api, repository, expected = {}, wait = pause) {
  const pulls = await api(
    'GET',
    '/repos/' + repository + '/pulls?state=open&base=main&per_page=100',
  );
  const candidates = pulls.filter((pr) => isTrustedReleasePullRequest(pr, repository));
  requireCondition(candidates.length <= 1, 'Multiple release PRs require review.');
  if (!candidates.length) return null;
  const number = candidates[0].number;
  // Check the bot's version-only delta against its original merge base before
  // allowing GitHub to bring trusted main changes into the branch.
  const candidate = await inspectRelease(api, repository, number, expected, { allowStale: true });
  if (candidate.body.includes('This PR was generated with')) {
    candidate.body = '• Update the application version to v' + candidate.version + '.';
    await api('PATCH', '/repos/' + repository + '/pulls/' + number, { body: candidate.body });
  }
  if (!candidate.stale) return candidate;
  await api('PUT', '/repos/' + repository + '/pulls/' + number + '/update-branch', {
    expected_head_sha: candidate.head,
  });
  // The update endpoint is asynchronous. Only hand a fresh, revalidated head to CI.
  for (let attempt = 0; attempt < 10; attempt++) {
    await wait(2000);
    const refreshed = await inspectRelease(api, repository, number, expected, { allowStale: true });
    if (!refreshed.stale) return refreshed;
  }
  throw new Error('Release branch update did not complete; retry the Release workflow.');
}
export async function mergeRelease(api, repository, number, expected) {
  requireCondition(
    shaPattern.test(expected.head ?? '') && shaPattern.test(expected.base ?? ''),
    'Validated commit SHAs are required.',
  );
  const candidate = await inspectRelease(api, repository, number, expected);
  const root = '/repos/' + repository;
  const result = await api('PUT', root + '/pulls/' + number + '/merge', {
    sha: candidate.head,
    merge_method: 'merge',
    commit_title: candidate.title + ' (#' + candidate.number + ')',
    commit_message: candidate.body,
  });
  requireCondition(
    result.merged === true && shaPattern.test(result.sha ?? ''),
    'GitHub did not merge the release PR.',
  );
  const [merged, validated] = await Promise.all([
    api('GET', root + '/git/commits/' + result.sha),
    api('GET', root + '/git/commits/' + candidate.head),
  ]);
  requireCondition(
    merged.tree?.sha && merged.tree.sha === validated.tree?.sha,
    'Merged tree differs from the validated release; publication stopped.',
  );
  // A native repository setting may already have removed the branch.
  const branchPath = root + '/git/ref/heads/' + candidate.branch;
  try {
    const ref = await api('GET', branchPath);
    requireCondition(
      ref.object.sha === candidate.head,
      'Release branch changed; refusing to delete it.',
    );
    await api('DELETE', root + '/git/refs/heads/' + candidate.branch);
  } catch (error) {
    if (error.status !== 404) {
      if (error.status !== 422) throw error;
      const exists = await api('GET', branchPath).then(
        () => true,
        (cause) => {
          if (cause.status === 404) return false;
          throw cause;
        },
      );
      requireCondition(!exists, 'Release branch still exists after deletion was rejected.');
    }
  }
  return { ...candidate, merge: result.sha };
}
function githubClient() {
  const token = process.env.GH_TOKEN;
  requireCondition(token, 'GH_TOKEN is required.');
  return async (method, path, body) => {
    const response = await fetch((process.env.GITHUB_API_URL ?? 'https://api.github.com') + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const error = new Error(
        'GitHub request failed: ' + method + ' ' + path + ' (' + response.status + ')',
      );
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  };
}
function output(candidate) {
  if (!candidate) {
    console.log('No eligible release PR.');
    return;
  }
  const values = {
    pr_number: candidate.number,
    head_sha: candidate.head,
    base_sha: candidate.base,
    version: candidate.version,
    merge_sha: candidate.merge ?? '',
  };
  for (const [name, value] of Object.entries(values)) {
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, name + '=' + value + '\n');
  }
  console.log(
    candidate.merge
      ? 'Merged release PR #' + candidate.number + ' at ' + candidate.merge
      : 'Validated release PR #' + candidate.number + ' at ' + candidate.head,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = process.env.GITHUB_REPOSITORY;
  requireCondition(
    typeof repository === 'string' && /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository),
    'GITHUB_REPOSITORY is required.',
  );
  const api = githubClient();
  if (process.argv[2] === 'select')
    output(await selectRelease(api, repository, { base: process.env.BASE_SHA }));
  else if (process.argv[2] === 'merge')
    output(
      await mergeRelease(api, repository, Number(process.env.PR_NUMBER), {
        head: process.env.HEAD_SHA,
        base: process.env.BASE_SHA,
      }),
    );
  else throw new Error('Use select or merge.');
}
