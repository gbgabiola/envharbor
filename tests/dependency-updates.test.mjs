import { expect, it } from 'vitest';
import { compatibleUpdates } from '../scripts/update-compatible-dependencies.mjs';
it('selects stable compatible updates without widening pinned versions or changing runtimes', () => {
  const manifest = {
    engines: { node: '26.13.1' },
    dependencies: { api: '1.2.0', preview: '0.4.1', major: '2.3.0', prerelease: '1.0.0' },
    devDependencies: { test: '5.1.0' },
  };
  const updates = compatibleUpdates(manifest, {
    api: { latest: '1.3.1' },
    preview: { latest: '0.5.0' },
    major: { latest: '3.0.0' },
    prerelease: { latest: '1.1.0-beta.1' },
    test: { latest: '5.1.2' },
  });
  expect(updates).toEqual({ dependencies: ['api@1.3.1'], devDependencies: ['test@5.1.2'] });
});
it('does not downgrade, repeat, or parse unsupported version ranges', () => {
  expect(
    compatibleUpdates(
      { dependencies: { one: '1.2.3', two: '1.2.3', three: '^1.0.0' } },
      { one: { latest: '1.1.9' }, two: { latest: '1.2.3' }, three: { latest: '1.1.0' } },
    ),
  ).toEqual({ dependencies: [], devDependencies: [] });
});
