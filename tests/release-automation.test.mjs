import { describe, expect, it, vi } from 'vitest';
import {
  inspectRelease,
  isTrustedReleasePullRequest,
  mergeRelease,
  selectRelease,
  validateReleaseDocuments,
} from '../scripts/release-automation.mjs';

const repository = 'gbgabiola/envharbor';
const baseSha = 'a'.repeat(40),
  headSha = 'b'.repeat(40),
  mergeSha = 'c'.repeat(40),
  treeSha = 'd'.repeat(40);
function fixtures() {
  const base = {
    'package.json': {
      name: 'envharbor',
      version: '0.0.0',
      scripts: { test: 'vitest run' },
      dependencies: { example: '1.0.0' },
    },
    'package-lock.json': {
      name: 'envharbor',
      version: '0.0.0',
      lockfileVersion: 3,
      packages: {
        '': { version: '0.0.0', dependencies: { example: '1.0.0' } },
        'node_modules/example': { version: '1.0.0', integrity: 'expected' },
      },
    },
    '.release-please-manifest.json': { '.': '0.0.0' },
  };
  const head = structuredClone(base);
  head['package.json'].version = '0.1.0';
  head['package-lock.json'].version = '0.1.0';
  head['package-lock.json'].packages[''].version = '0.1.0';
  head['.release-please-manifest.json']['.'] = '0.1.0';
  const pr = {
    number: 2,
    state: 'open',
    draft: false,
    user: { login: 'github-actions[bot]', id: 41898282, type: 'Bot' },
    base: { ref: 'main', sha: baseSha, repo: { full_name: repository } },
    head: {
      ref: 'release-please--branches--main--components--envharbor',
      sha: headSha,
      repo: { full_name: repository },
    },
    labels: [{ name: 'autorelease: pending' }],
    title: 'chore(release): release v0.1.0',
    body: '• Update the application version.',
    changed_files: 3,
  };
  return { base, head, pr };
}
function fakeApi(fixture = fixtures(), overrides = {}) {
  const root = '/repos/' + repository;
  const api = vi.fn(async (method, path, body) => {
    if (overrides.respond) {
      const result = await overrides.respond(method, path, body);
      if (result !== undefined) return result;
    }
    if (method === 'GET' && path === root + '/pulls?state=open&base=main&per_page=100')
      return [fixture.pr];
    if (method === 'GET' && path === root + '/pulls/2') return fixture.pr;
    if (path === root + '/git/ref/heads/main') return { object: { sha: baseSha } };
    if (path === root + '/compare/' + baseSha + '...' + fixture.pr.head.sha)
      return { behind_by: 0, ahead_by: 1, merge_base_commit: { sha: baseSha } };
    if (path === root + '/pulls/2/files?per_page=100')
      return Object.keys(fixture.base).map((filename) => ({ filename, status: 'modified' }));
    if (path.startsWith(root + '/contents/')) {
      const [file, ref] = path.slice((root + '/contents/').length).split('?ref=');
      const content = JSON.stringify(ref === baseSha ? fixture.base[file] : fixture.head[file]);
      return {
        type: 'file',
        encoding: 'base64',
        size: content.length,
        content: Buffer.from(content).toString('base64'),
      };
    }
    if (method === 'PUT' && path === root + '/pulls/2/merge')
      return { merged: true, sha: mergeSha };
    if (path === root + '/git/commits/' + headSha || path === root + '/git/commits/' + mergeSha)
      return { tree: { sha: treeSha } };
    if (method === 'GET' && path === root + '/git/ref/heads/' + fixture.pr.head.ref)
      return { object: { sha: headSha } };
    if (method === 'DELETE' && path === root + '/git/refs/heads/' + fixture.pr.head.ref)
      return null;
    throw new Error('Unexpected API call: ' + method + ' ' + path);
  });
  return api;
}
const writeCalls = (api) =>
  api.mock.calls.filter(([method]) => method === 'PUT' || method === 'DELETE');
describe('release PR eligibility', () => {
  it('selects only a same-repository pending release-please PR', async () => {
    const api = fakeApi();
    expect(await selectRelease(api, repository)).toMatchObject({
      number: 2,
      head: headSha,
      base: baseSha,
      version: '0.1.0',
    });
    expect(writeCalls(api)).toHaveLength(0);
  });
  it.each([
    [
      'human author',
      (pr) => {
        pr.user.login = 'someone';
      },
    ],
    [
      'spoofed bot id',
      (pr) => {
        pr.user.id = 123;
      },
    ],
    [
      'fork',
      (pr) => {
        pr.head.repo.full_name = 'another/envharbor';
      },
    ],
    [
      'ordinary branch',
      (pr) => {
        pr.head.ref = 'feat/release';
      },
    ],
    [
      'wrong base',
      (pr) => {
        pr.base.ref = 'develop';
      },
    ],
    [
      'draft',
      (pr) => {
        pr.draft = true;
      },
    ],
    [
      'closed',
      (pr) => {
        pr.state = 'closed';
      },
    ],
    [
      'missing label',
      (pr) => {
        pr.labels = [];
      },
    ],
    [
      'wrong title',
      (pr) => {
        pr.title = 'feat(vault): add a feature';
      },
    ],
  ])('does not select %s', async (_, mutate) => {
    const fixture = fixtures();
    mutate(fixture.pr);
    const api = fakeApi(fixture);
    expect(isTrustedReleasePullRequest(fixture.pr, repository)).toBe(false);
    expect(await selectRelease(api, repository)).toBeNull();
    expect(writeCalls(api)).toHaveLength(0);
  });
  it('stops if multiple trusted release PRs are open', async () => {
    const { pr } = fixtures();
    await expect(selectRelease(async () => [pr, { ...pr, number: 3 }], repository)).rejects.toThrow(
      'Multiple release PRs',
    );
  });
});
describe('release content validation', () => {
  it('accepts only consistent version increases', () => {
    const { base, head, pr } = fixtures();
    expect(validateReleaseDocuments(base, head, pr.title)).toBe('0.1.0');
  });
  it.each([
    [
      'script change',
      (head) => {
        head['package.json'].scripts.test = 'run-untrusted-code';
      },
    ],
    [
      'dependency change',
      (head) => {
        head['package.json'].dependencies.example = '2.0.0';
      },
    ],
    [
      'lockfile integrity change',
      (head) => {
        head['package-lock.json'].packages['node_modules/example'].integrity = 'changed';
      },
    ],
    [
      'extra manifest package',
      (head) => {
        head['.release-please-manifest.json'].another = '0.1.0';
      },
    ],
    [
      'version mismatch',
      (head) => {
        head['package-lock.json'].version = '9.0.0';
      },
    ],
  ])('rejects %s', (_, mutate) => {
    const { base, head, pr } = fixtures();
    mutate(head);
    expect(() => validateReleaseDocuments(base, head, pr.title)).toThrow();
  });
  it('rejects non-increasing versions', () => {
    const { base } = fixtures();
    expect(() =>
      validateReleaseDocuments(base, structuredClone(base), 'chore(release): release v0.0.0'),
    ).toThrow('must increase');
  });
  it('rejects files outside the version-only allowlist', async () => {
    const api = fakeApi(fixtures(), {
      respond: async (_, path) =>
        path.endsWith('/files?per_page=100')
          ? [
              { filename: 'package.json', status: 'modified' },
              { filename: 'package-lock.json', status: 'modified' },
              { filename: '.github/workflows/release.yml', status: 'modified' },
            ]
          : undefined,
    });
    await expect(inspectRelease(api, repository, 2)).rejects.toThrow(
      'Unexpected release file changes',
    );
    expect(writeCalls(api)).toHaveLength(0);
  });
  it('rejects a branch based on an older main commit', async () => {
    const api = fakeApi(fixtures(), {
      respond: async (_, path) =>
        path.includes('/compare/')
          ? { behind_by: 1, ahead_by: 1, merge_base_commit: { sha: 'e'.repeat(40) } }
          : undefined,
    });
    await expect(inspectRelease(api, repository, 2)).rejects.toThrow('current main');
  });
  it('requires a PR description', async () => {
    const fixture = fixtures();
    fixture.pr.body = '';
    await expect(inspectRelease(fakeApi(fixture), repository, 2)).rejects.toThrow('description');
  });
});
describe('guarded history-preserving merge and cleanup', () => {
  it('merges the validated head, preserves the PR message, and deletes only its branch', async () => {
    const fixture = fixtures(),
      api = fakeApi(fixture);
    expect(await mergeRelease(api, repository, 2, { head: headSha, base: baseSha })).toMatchObject({
      merge: mergeSha,
    });
    expect(writeCalls(api)).toEqual([
      [
        'PUT',
        '/repos/' + repository + '/pulls/2/merge',
        {
          sha: headSha,
          merge_method: 'merge',
          commit_title: fixture.pr.title + ' (#2)',
          commit_message: fixture.pr.body,
        },
      ],
      ['DELETE', '/repos/' + repository + '/git/refs/heads/' + fixture.pr.head.ref],
    ]);
  });
  it.each(['head', 'base'])('refuses a stale validated %s', async (field) => {
    const api = fakeApi();
    await expect(
      mergeRelease(api, repository, 2, { head: headSha, base: baseSha, [field]: 'e'.repeat(40) }),
    ).rejects.toThrow('changed');
    expect(writeCalls(api)).toHaveLength(0);
  });
  it('stops publication if GitHub refuses the merge', async () => {
    const api = fakeApi(fixtures(), {
      respond: async (method) => (method === 'PUT' ? { merged: false } : undefined),
    });
    await expect(
      mergeRelease(api, repository, 2, { head: headSha, base: baseSha }),
    ).rejects.toThrow('did not merge');
    expect(writeCalls(api).some(([method]) => method === 'DELETE')).toBe(false);
  });
  it('stops publication if the resulting source tree was not the validated tree', async () => {
    const api = fakeApi(fixtures(), {
      respond: async (_, path) =>
        path.endsWith('/git/commits/' + mergeSha) ? { tree: { sha: 'e'.repeat(40) } } : undefined,
    });
    await expect(
      mergeRelease(api, repository, 2, { head: headSha, base: baseSha }),
    ).rejects.toThrow('differs');
    expect(writeCalls(api).some(([method]) => method === 'DELETE')).toBe(false);
  });
  it('handles branch deletion already performed by repository settings', async () => {
    const fixture = fixtures();
    const api = fakeApi(fixture, {
      respond: async (_, path) => {
        if (path.endsWith('/git/ref/heads/' + fixture.pr.head.ref)) {
          const error = new Error('Not found');
          error.status = 404;
          throw error;
        }
      },
    });
    expect(await mergeRelease(api, repository, 2, { head: headSha, base: baseSha })).toMatchObject({
      merge: mergeSha,
    });
  });
  it('does not delete a branch that changed after the merge', async () => {
    const fixture = fixtures();
    const api = fakeApi(fixture, {
      respond: async (_, path) =>
        path.endsWith('/git/ref/heads/' + fixture.pr.head.ref)
          ? { object: { sha: 'e'.repeat(40) } }
          : undefined,
    });
    await expect(
      mergeRelease(api, repository, 2, { head: headSha, base: baseSha }),
    ).rejects.toThrow('refusing to delete');
    expect(writeCalls(api).some(([method]) => method === 'DELETE')).toBe(false);
  });
});

function staleReleaseApi({
  pendingPolls = 0,
  complete = true,
  mutateOld,
  mutateFresh,
  moveMain = false,
  conflict = false,
} = {}) {
  const fixture = fixtures();
  const ancestor = 'e'.repeat(40),
    updatedHead = 'f'.repeat(40);
  const oldBase = structuredClone(fixture.base),
    oldHead = structuredClone(fixture.head);
  // Main may legitimately update dependencies while the version-only PR is left alone.
  fixture.base['package.json'].dependencies.example = '2.0.0';
  fixture.base['package-lock.json'].packages[''].dependencies.example = '2.0.0';
  fixture.base['package-lock.json'].packages['node_modules/example'].version = '2.0.0';
  const freshHead = structuredClone(fixture.base);
  freshHead['package.json'].version = '0.1.0';
  freshHead['package-lock.json'].version = '0.1.0';
  freshHead['package-lock.json'].packages[''].version = '0.1.0';
  freshHead['.release-please-manifest.json']['.'] = '0.1.0';
  mutateOld?.(oldHead);
  mutateFresh?.(freshHead);
  let requested = false,
    polls = 0;
  const api = fakeApi(fixture, {
    respond: async (method, path, body) => {
      if (method === 'PUT' && path.endsWith('/update-branch')) {
        expect(body).toEqual({ expected_head_sha: headSha });
        if (conflict) {
          const error = new Error('Head changed');
          error.status = 422;
          throw error;
        }
        requested = true;
        return { message: 'Updating pull request branch.' };
      }
      if (method === 'GET' && path.endsWith('/pulls/2')) {
        if (requested && complete && ++polls > pendingPolls) fixture.pr.head.sha = updatedHead;
        return fixture.pr;
      }
      if (path.endsWith('/git/ref/heads/main') && requested && moveMain)
        return { object: { sha: '9'.repeat(40) } };
      if (path.includes('/compare/'))
        return fixture.pr.head.sha === updatedHead
          ? { behind_by: 0, ahead_by: 2, merge_base_commit: { sha: baseSha } }
          : { behind_by: 1, ahead_by: 1, merge_base_commit: { sha: ancestor } };
      if (path.includes('/contents/')) {
        const [file, ref] = path.split('/contents/')[1].split('?ref=');
        const documents = {
          [ancestor]: oldBase,
          [headSha]: oldHead,
          [baseSha]: fixture.base,
          [updatedHead]: freshHead,
        };
        const content = JSON.stringify(documents[ref][file]);
        return {
          type: 'file',
          encoding: 'base64',
          size: content.length,
          content: Buffer.from(content).toString('base64'),
        };
      }
    },
  });
  return { api, updatedHead };
}
describe('refreshing stale release branches before CI', () => {
  it('validates the original version-only delta, updates the branch, and selects the fresh head', async () => {
    const { api, updatedHead } = staleReleaseApi({ pendingPolls: 1 });
    const wait = vi.fn(async () => {});
    expect(await selectRelease(api, repository, { base: baseSha }, wait)).toMatchObject({
      number: 2,
      head: updatedHead,
      base: baseSha,
      version: '0.1.0',
      stale: false,
    });
    expect(wait).toHaveBeenCalledTimes(2);
    expect(writeCalls(api)).toEqual([
      ['PUT', '/repos/' + repository + '/pulls/2/update-branch', { expected_head_sha: headSha }],
    ]);
  });
  it('rejects unsafe changes before requesting a branch update', async () => {
    const { api } = staleReleaseApi({
      mutateOld: (head) => {
        head['package.json'].scripts.test = 'unsafe';
      },
    });
    await expect(selectRelease(api, repository, {}, async () => {})).rejects.toThrow(
      'version fields only',
    );
    expect(writeCalls(api)).toHaveLength(0);
  });
  it('revalidates updated content before allowing CI to proceed', async () => {
    const { api } = staleReleaseApi({
      mutateFresh: (head) => {
        head['package.json'].scripts.test = 'unsafe';
      },
    });
    await expect(selectRelease(api, repository, {}, async () => {})).rejects.toThrow(
      'version fields only',
    );
    expect(writeCalls(api)).toHaveLength(1);
  });
  it('stops if the asynchronous update never becomes current', async () => {
    const { api } = staleReleaseApi({ complete: false });
    const wait = vi.fn(async () => {});
    await expect(selectRelease(api, repository, {}, wait)).rejects.toThrow(
      'update did not complete',
    );
    expect(wait).toHaveBeenCalledTimes(10);
    expect(writeCalls(api)).toHaveLength(1);
  });
  it('stops if main advances during the refresh', async () => {
    const { api } = staleReleaseApi({ moveMain: true });
    await expect(selectRelease(api, repository, { base: baseSha }, async () => {})).rejects.toThrow(
      'Main changed',
    );
    expect(writeCalls(api)).toHaveLength(1);
  });
  it('uses the expected head guard instead of overwriting concurrent branch updates', async () => {
    const { api } = staleReleaseApi({ conflict: true });
    await expect(selectRelease(api, repository, {}, async () => {})).rejects.toThrow(
      'Head changed',
    );
    expect(writeCalls(api)).toHaveLength(1);
  });
  it('never refreshes a stale branch after CI has already validated a head', async () => {
    const { api } = staleReleaseApi();
    await expect(
      mergeRelease(api, repository, 2, { head: headSha, base: baseSha }),
    ).rejects.toThrow('current main');
    expect(writeCalls(api)).toHaveLength(0);
  });
});

it('keeps generated release PR descriptions limited to the version change', async () => {
  const fixture = fixtures();
  fixture.pr.body += '\nThis PR was generated with Release Please.';
  const api = fakeApi(fixture, {
    respond: async (method, path, body) => {
      if (method === 'PATCH' && path === '/repos/' + repository + '/pulls/2') {
        fixture.pr.body = body.body;
        return {};
      }
    },
  });
  const candidate = await selectRelease(api, repository);
  expect(candidate.body).toBe('• Update the application version to v0.1.0.');
  expect(api.mock.calls.filter(([method]) => method === 'PATCH')).toEqual([
    [
      'PATCH',
      '/repos/' + repository + '/pulls/2',
      { body: '• Update the application version to v0.1.0.' },
    ],
  ]);
});

it('accepts a deletion race only after confirming the release branch is absent', async () => {
  const fixture = fixtures();
  let refs = 0;
  const api = fakeApi(fixture, {
    respond: async (method, path) => {
      if (method === 'DELETE') {
        const error = new Error('Reference does not exist');
        error.status = 422;
        throw error;
      }
      if (path.endsWith('/git/ref/heads/' + fixture.pr.head.ref) && ++refs === 2) {
        const error = new Error('Not found');
        error.status = 404;
        throw error;
      }
    },
  });
  expect(await mergeRelease(api, repository, 2, { head: headSha, base: baseSha })).toMatchObject({
    merge: mergeSha,
  });
  expect(refs).toBe(2);
});
it('does not hide a rejected branch deletion when the branch still exists', async () => {
  const api = fakeApi(fixtures(), {
    respond: async (method) => {
      if (method === 'DELETE') {
        const error = new Error('Deletion rejected');
        error.status = 422;
        throw error;
      }
    },
  });
  await expect(mergeRelease(api, repository, 2, { head: headSha, base: baseSha })).rejects.toThrow(
    'still exists',
  );
});
