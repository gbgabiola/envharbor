import { useEffect, useMemo, useRef, useState } from 'react';
import { decryptVariables, encryptVariables } from '../lib/crypto';
import { compareVariables, type ComparisonRow } from '../lib/comparison';
import { useVaultMemory, vaultMemory } from '../lib/vault-memory';
import { variableSchema, type Environment, type Variable } from '../lib/models';
import { repository, ConflictError } from '../lib/repository';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { ComparisonValue } from './comparison-value';
import { ComparisonEditor, draftChanged, type ComparisonDraft } from './comparison-editor';

export function EnvironmentComparison({
  environments,
  initialId,
  vaultId,
  vaultKey,
  epoch,
  onClose,
  reload,
}: {
  environments: Environment[];
  initialId: string;
  vaultId: string;
  vaultKey: CryptoKey;
  epoch: number;
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const [leftId, setLeftId] = useState(initialId);
  const [rightId, setRightId] = useState(
    environments.find((environment) => environment.id !== initialId)?.id ?? '',
  );
  const [result, setResult] = useState<{
    left: Environment;
    right: Environment;
    leftRows: Variable[];
    rightRows: Variable[];
  } | null>(null);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [needsReload, setNeedsReload] = useState(false);
  const [search, setSearch] = useState(''),
    [differencesOnly, setDifferencesOnly] = useState(true),
    [page, setPage] = useState(0);
  const [draft, setDraft] = useState<ComparisonDraft | null>(null),
    [editError, setEditError] = useState('');
  const [busy, setBusy] = useState(false),
    [confirmTransfer, setConfirmTransfer] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null),
    [revealEpoch, setRevealEpoch] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const memory = useVaultMemory(),
    unlocked = memory.key === vaultKey && memory.epoch === epoch;
  const left = environments.find((environment) => environment.id === leftId),
    right = environments.find((environment) => environment.id === rightId);
  const dirty = Boolean(draft && draftChanged(draft));
  useEffect(() => {
    if (!unlocked) {
      setResult(null);
      setDraft(null);
      setPending(null);
      setConfirmTransfer(false);
      setNotice('');
    }
  }, [unlocked]);
  useEffect(() => {
    if (!dirty || !unlocked) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, unlocked]);
  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    if (!unlocked || !left || !right || left.id === right.id) return;
    void Promise.all([
      decryptVariables(vaultKey, vaultId, left.id, left.payload),
      decryptVariables(vaultKey, vaultId, right.id, right.payload),
    ])
      .then(([leftRows, rightRows]) => {
        if (!active) return;
        vaultMemory.assert(vaultKey, epoch);
        setResult({ left, right, leftRows, rightRows });
      })
      .catch(() => {
        if (active)
          setError('Unable to compare these environments. Reload the latest data and retry.');
      });
    return () => {
      active = false;
    };
  }, [unlocked, left, right, vaultKey, vaultId, epoch]);
  const current = result?.left === left && result?.right === right ? result : null;
  const compared = useMemo(
    () => (current ? compareVariables(current.leftRows, current.rightRows) : []),
    [current],
  );
  const filtered = compared.filter(
    (row) =>
      (!differencesOnly || row.status !== 'same') &&
      row.key.toLowerCase().includes(search.toLowerCase()),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / 100)),
    pageIndex = Math.min(page, pageCount - 1);
  const differences = compared.filter((row) => row.status !== 'same').length;
  function request(action: () => void) {
    if (busy) return;
    if (dirty) setPending(() => action);
    else action();
  }
  function changeView(action: () => void) {
    request(() => {
      setConfirmTransfer(false);
      setRevealEpoch((value) => value + 1);
      setPage(0);
      action();
    });
  }
  function edit(
    environment: Environment,
    rows: Variable[],
    name: string,
    source?: { variable: Variable; environment: Environment },
  ) {
    request(() => {
      const existing = rows.find((row) => row.key === name);
      const baseline = existing ?? { id: crypto.randomUUID(), key: name, value: '', note: '' };
      setDraft({
        environment,
        rows,
        baseline,
        variable: source
          ? { ...baseline, value: source.variable.value, note: source.variable.note }
          : { ...baseline },
        sourceName: source?.environment.name,
      });
      setEditError('');
      setRevealEpoch((value) => value + 1);
    });
  }
  async function refresh(discardDraft = false) {
    setError('');
    try {
      vaultMemory.assert(vaultKey, epoch);
      await reload();
      vaultMemory.assert(vaultKey, epoch);
      if (alive.current) {
        setNeedsReload(false);
        if (discardDraft) {
          setDraft(null);
          setConfirmTransfer(false);
        }
        setNotice('Latest environment data reloaded.');
      }
    } catch {
      if (alive.current) setError('Unable to reload. Check your connection and retry.');
    }
  }
  async function save() {
    if (!draft || !draftChanged(draft) || busy || needsReload) return;
    const parsed = variableSchema.safeParse(draft.variable);
    if (!parsed.success) {
      setEditError('Enter a valid variable value and note.');
      return;
    }
    setBusy(true);
    setEditError('');
    let saved = false;
    try {
      vaultMemory.assert(vaultKey, epoch);
      const latest = environments.find((environment) => environment.id === draft.environment.id);
      if (!latest || latest.revision !== draft.environment.revision) throw new ConflictError();
      const next = draft.rows.some((row) => row.key === parsed.data.key)
        ? draft.rows.map((row) => (row.key === parsed.data.key ? parsed.data : row))
        : [...draft.rows, parsed.data];
      const payload = await encryptVariables(vaultKey, vaultId, draft.environment.id, next);
      vaultMemory.assert(vaultKey, epoch);
      await repository.saveEnvironment(draft.environment.id, draft.environment.revision, payload);
      saved = true;
      setNeedsReload(true);
      vaultMemory.assert(vaultKey, epoch);
      if (!alive.current) return;
      setResult((previous) =>
        previous
          ? {
              ...previous,
              leftRows: previous.left.id === draft.environment.id ? next : previous.leftRows,
              rightRows: previous.right.id === draft.environment.id ? next : previous.rightRows,
            }
          : null,
      );
      setConfirmTransfer(false);
      setRevealEpoch((value) => value + 1);
      setNotice('Saved ' + draft.variable.key + ' in ' + draft.environment.name + '.');
      try {
        await reload();
        vaultMemory.assert(vaultKey, epoch);
        if (alive.current) {
          setNeedsReload(false);
          setDraft(null);
        }
      } catch {
        if (
          alive.current &&
          vaultMemory.get().key === vaultKey &&
          vaultMemory.get().epoch === epoch
        )
          setEditError(
            'Saved successfully, but the latest data could not be reloaded. Your draft is preserved. Reload before editing again.',
          );
      }
    } catch (cause) {
      if (
        alive.current &&
        vaultMemory.get().key === vaultKey &&
        vaultMemory.get().epoch === epoch
      ) {
        setNeedsReload(true);
        setConfirmTransfer(false);
        setEditError(
          saved
            ? 'Saved successfully. Reload the latest data before editing again.'
            : cause instanceof ConflictError
              ? 'This environment changed elsewhere. Your draft is preserved. Reload the latest data before trying again.'
              : 'Unable to confirm the save. Your draft is preserved. Reload the latest data to check before trying again.',
        );
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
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
  if (!unlocked) return null;
  return (
    <>
      <Dialog
        title="Compare environments"
        description="Reveal values and notes individually. Save each environment separately."
        open
        wide
        closeDisabled={busy}
        onOpenChange={(open) => {
          if (!open) request(onClose);
        }}
      >
        <div className="comparison-panel">
          <div className="comparison-selectors">
            <label>
              First environment
              <select
                disabled={busy}
                value={leftId}
                onChange={(event) => {
                  const value = event.target.value;
                  changeView(() => setLeftId(value));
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
                disabled={busy}
                value={rightId}
                onChange={(event) => {
                  const value = event.target.value;
                  changeView(() => setRightId(value));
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
          {notice && <p role="status">{notice}</p>}
          {needsReload && !error && (
            <Button variant="outline" disabled={busy} onClick={() => void refresh()}>
              Reload comparison
            </Button>
          )}
          {left?.id === right?.id ? (
            <p role="status">Choose two different environments.</p>
          ) : error ? (
            <div>
              <p role="alert" className="error">
                {error}
              </p>
              <Button variant="outline" onClick={() => void refresh()}>
                Reload comparison
              </Button>
            </div>
          ) : !current ? (
            <p role="status">Comparing environments…</p>
          ) : (
            <>
              <p role="status" className="muted">
                {compared.length} variable name{compared.length === 1 ? '' : 's'} · {differences}{' '}
                difference{differences === 1 ? '' : 's'}
              </p>
              <label>
                Search compared variable names
                <input
                  type="search"
                  autoComplete="off"
                  value={search}
                  onChange={(event) => {
                    const value = event.target.value;
                    changeView(() => setSearch(value));
                  }}
                />
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={differencesOnly}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    changeView(() => setDifferencesOnly(checked));
                  }}
                />
                Show differences only
              </label>
              {!filtered.length ? (
                <p role="status">
                  {!compared.length
                    ? 'Both environments are empty.'
                    : search
                      ? 'No variables match these filters.'
                      : 'Both environments have the same variable names, values, and notes.'}
                </p>
              ) : (
                <div
                  className="comparison-results"
                  tabIndex={0}
                  role="region"
                  aria-label="Compared variables"
                >
                  <table className="comparison-editor-table">
                    <caption className="sr-only">
                      {left?.name} compared with {right?.name}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Variable</th>
                        <th scope="col">Comparison</th>
                        <th scope="col">{left?.name}</th>
                        <th scope="col">{right?.name}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.slice(pageIndex * 100, (pageIndex + 1) * 100).map((row) => (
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
                          {[
                            {
                              environment: current.left,
                              variables: current.leftRows,
                              other: current.right,
                              otherRows: current.rightRows,
                            },
                            {
                              environment: current.right,
                              variables: current.rightRows,
                              other: current.left,
                              otherRows: current.leftRows,
                            },
                          ].map((side) => {
                            const variable = side.variables.find((item) => item.key === row.key);
                            return (
                              <td key={side.environment.id + ':' + revealEpoch}>
                                <ComparisonValue
                                  environment={side.environment}
                                  variable={variable}
                                  other={side.other}
                                  busy={busy || needsReload}
                                  onNotice={(message) => {
                                    if (
                                      vaultMemory.get().key === vaultKey &&
                                      vaultMemory.get().epoch === epoch
                                    )
                                      setNotice(message);
                                  }}
                                  onEdit={() => edit(side.environment, side.variables, row.key)}
                                  onTransfer={() => {
                                    if (variable)
                                      edit(side.other, side.otherRows, row.key, {
                                        variable,
                                        environment: side.environment,
                                      });
                                  }}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {pageCount > 1 && (
                    <nav className="comparison-pagination" aria-label="Comparison pages">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pageIndex === 0 || busy}
                        onClick={() => changeView(() => setPage(pageIndex - 1))}
                      >
                        Previous
                      </Button>
                      <span>
                        Page {pageIndex + 1} of {pageCount}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pageIndex + 1 === pageCount || busy}
                        onClick={() => changeView(() => setPage(pageIndex + 1))}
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
            Different values can be intentional between environments. “Copy value” uses your
            clipboard; “Use in” opens a destination review.
          </p>
        </div>
      </Dialog>
      {draft && (
        <ComparisonEditor
          draft={draft}
          busy={busy}
          error={editError}
          changed={dirty && !needsReload}
          onChange={(variable) =>
            setDraft((previous) => (previous ? { ...previous, variable } : null))
          }
          onClose={() =>
            request(() => {
              setDraft(null);
              setConfirmTransfer(false);
            })
          }
          onSave={() => {
            if (draft.sourceName) setConfirmTransfer(true);
            else void save();
          }}
          onReload={() =>
            request(() => {
              void refresh(true);
            })
          }
        />
      )}
      {confirmTransfer && draft && (
        <Dialog
          title={'Copy ' + draft.variable.key + ' to ' + draft.environment.name + '?'}
          description={
            'Copy the reviewed value and note from ' +
            draft.sourceName +
            ' into ' +
            draft.environment.name +
            (draft.rows.some((row) => row.key === draft.variable.key)
              ? '. Existing data for this variable will be replaced.'
              : '. This variable will be added to the destination.')
          }
          open
          closeDisabled={busy}
          onOpenChange={(open) => {
            if (!open && !busy) setConfirmTransfer(false);
          }}
        >
          <p
            className={
              draft.environment.name.toLowerCase() === 'production' ? 'comparison-production' : ''
            }
          >
            Destination: <strong>{draft.environment.name}</strong>
          </p>
          <div className="dialog-actions">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmTransfer(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Confirm copy to ' + draft.environment.name}
            </Button>
          </div>
        </Dialog>
      )}
      {pending && (
        <Dialog
          title="Discard unsaved changes?"
          description="Your draft has not been saved. Discard it to continue."
          open
          onOpenChange={(open) => {
            if (!open) setPending(null);
          }}
        >
          <div className="dialog-actions">
            <Button variant="outline" onClick={() => setPending(null)}>
              Keep editing
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const action = pending;
                setPending(null);
                setDraft(null);
                setConfirmTransfer(false);
                action();
              }}
            >
              Discard changes
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
