import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
export function compatibleUpdates(manifest, outdated) {
  const groups = { dependencies: [], devDependencies: [] };
  for (const group of Object.keys(groups))
    for (const [name, current] of Object.entries(manifest[group] ?? {})) {
      const latest = outdated[name]?.latest,
        from = /^(\d+)\.(\d+)\.(\d+)$/.exec(current),
        to = typeof latest === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(latest) : null;
      if (!from || !to || from[1] !== to[1] || (from[1] === '0' && from[2] !== to[2])) continue;
      const previous = from.slice(1).map(Number),
        candidate = to.slice(1).map(Number);
      if (
        candidate[1] > previous[1] ||
        (candidate[1] === previous[1] && candidate[2] > previous[2])
      )
        groups[group].push(name + '@' + latest);
    }
  return groups;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let output;
  try {
    output = execFileSync('npm', ['outdated', '--json', '--loglevel=error'], { encoding: 'utf8' });
  } catch (error) {
    if (error.status !== 1) throw error;
    output = error.stdout;
  }
  const groups = compatibleUpdates(
    JSON.parse(readFileSync('package.json', 'utf8')),
    JSON.parse(output || '{}'),
  );
  for (const [group, packages] of Object.entries(groups))
    if (packages.length)
      execFileSync(
        'npm',
        [
          'install',
          '--save-exact',
          '--ignore-scripts',
          '--no-audit',
          '--no-fund',
          ...(group === 'devDependencies' ? ['--save-dev'] : []),
          ...packages,
        ],
        { stdio: 'inherit' },
      );
  console.log('Reviewed pinned dependencies for compatible stable updates.');
}
