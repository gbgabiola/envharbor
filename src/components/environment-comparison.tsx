import { useEffect, useState } from 'react';
import { decryptVariables } from '../lib/crypto';
import { compareVariables, type ComparisonRow } from '../lib/comparison';
import { useVaultMemory, vaultMemory } from '../lib/vault-memory';
import type { Environment } from '../lib/models';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';

export function EnvironmentComparison({
  environments,
  initialId,
  vaultId,
  vaultKey,
  epoch,
  onClose,
}: {
  environments: Environment[];
  initialId: string;
  vaultId: string;
  vaultKey: CryptoKey;
  epoch: number;
  onClose: () => void;
}) {
  const [leftId, setLeftId] = useState(initialId);
  const [rightId, setRightId] = useState(
    environments.find((environment) => environment.id !== initialId)?.id ?? '',
  );
  const [result, setResult] = useState<{
    left: Environment;
    right: Environment;
    rows: ComparisonRow[];
  } | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [differencesOnly, setDifferencesOnly] = useState(true);
  const [page, setPage] = useState(0);
  const memory = useVaultMemory();
  const unlocked = memory.key === vaultKey && memory.epoch === epoch;
  const left = environments.find((environment) => environment.id === leftId);
  const right = environments.find((environment) => environment.id === rightId);
  useEffect(() => {
    let alive = true;
    setResult(null);
    setError('');
    if (!unlocked || !left || !right || left.id === right.id) return;
    void Promise.all([
      decryptVariables(vaultKey, vaultId, left.id, left.payload),
      decryptVariables(vaultKey, vaultId, right.id, right.payload),
    ])
      .then(([first, second]) => {
        if (!alive) return;
        vaultMemory.assert(vaultKey, epoch);
        // Persist only names and comparison flags in component state, never decrypted values or notes.
        setResult({ left, right, rows: compareVariables(first, second) });
      })
      .catch(() => {
        if (alive)
          setError('Unable to compare these environments. Reload the latest data and retry.');
      });
    return () => {
      alive = false;
    };
  }, [unlocked, left, right, vaultKey, vaultId, epoch]);
  if (!unlocked) return null;
  const current = result?.left === left && result?.right === right ? result : null;
  const rows =
    current?.rows.filter(
      (row) =>
        (!differencesOnly || row.status !== 'same') &&
        row.key.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const differenceCount = current?.rows.filter((row) => row.status !== 'same').length ?? 0;
  const pageCount = Math.max(1, Math.ceil(rows.length / 100));
  const pageIndex = Math.min(page, pageCount - 1);
  const visibleRows = rows.slice(pageIndex * 100, (pageIndex + 1) * 100);
  function status(row: ComparisonRow) {
    switch (row.status) {
      case 'same':
        return 'Same value and note';
      case 'value':
        return 'Different value';
      case 'note':
        return 'Different note';
      case 'value-and-note':
        return 'Different value and note';
      case 'left-only':
        return 'Only in ' + left!.name;
      case 'right-only':
        return 'Only in ' + right!.name;
    }
  }
  return (
    <Dialog
      title="Compare environments"
      description="Compare variable presence, values, and notes. Secret values remain hidden."
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <div className="comparison-panel">
        <div className="comparison-selectors">
          <label>
            First environment
            <select
              value={leftId}
              onChange={(event) => {
                setPage(0);
                setLeftId(event.target.value);
              }}
            >
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Second environment
            <select
              value={rightId}
              onChange={(event) => {
                setPage(0);
                setRightId(event.target.value);
              }}
            >
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {left?.id === right?.id ? (
          <p role="status">Choose two different environments.</p>
        ) : error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : !current ? (
          <p role="status">Comparing environments…</p>
        ) : (
          <>
            <p role="status" className="muted">
              {current.rows.length} variable name{current.rows.length === 1 ? '' : 's'} ·{' '}
              {differenceCount} difference{differenceCount === 1 ? '' : 's'}
            </p>
            <label>
              Search compared variable names
              <input
                type="search"
                value={search}
                onChange={(event) => {
                  setPage(0);
                  setSearch(event.target.value);
                }}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={differencesOnly}
                onChange={(event) => {
                  setPage(0);
                  setDifferencesOnly(event.target.checked);
                }}
              />
              Show differences only
            </label>
            {!rows.length ? (
              <p role="status">
                {!current.rows.length
                  ? 'Both environments are empty.'
                  : search
                    ? 'No variables match these filters.'
                    : differencesOnly
                      ? 'Both environments have the same variable names, values, and notes.'
                      : 'No variables to compare.'}
              </p>
            ) : (
              <div
                className="comparison-results"
                tabIndex={0}
                role="region"
                aria-label="Compared variables"
              >
                <table>
                  <caption className="sr-only">
                    {left?.name} compared with {right?.name}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Variable</th>
                      <th scope="col">Comparison</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr key={row.key}>
                        <td>
                          <code>{row.key}</code>
                        </td>
                        <td>
                          <span
                            className={row.status === 'same' ? 'muted' : 'comparison-difference'}
                          >
                            {status(row)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {pageCount > 1 && (
                  <nav className="comparison-pagination" aria-label="Comparison pages">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pageIndex === 0}
                      onClick={() => setPage(pageIndex - 1)}
                    >
                      Previous
                    </Button>
                    <span>
                      Page {pageIndex + 1} of {pageCount}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pageIndex + 1 === pageCount}
                      onClick={() => setPage(pageIndex + 1)}
                    >
                      Next
                    </Button>
                  </nav>
                )}
              </div>
            )}
          </>
        )}
        <p className="muted small">
          Read-only comparison. Different values can be intentional between environments.
        </p>
      </div>
    </Dialog>
  );
}
