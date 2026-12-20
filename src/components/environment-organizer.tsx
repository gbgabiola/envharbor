import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import type { Environment, Variable } from '../lib/models';
import { decryptVariables, encryptVariables } from '../lib/crypto';
import { ConflictError, repository } from '../lib/repository';
import {
  moveItem,
  readVariableSort,
  sameOrder,
  sortVariables,
  writeVariableSort,
} from '../lib/ordering';
import { useVaultMemory, vaultMemory } from '../lib/vault-memory';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { ReorderHandle } from './reorder-handle';

export function EnvironmentOrganizer({
  environments,
  environmentId,
  serviceName,
  vaultId,
  vaultKey,
  epoch,
  reload,
  onClose,
  notify,
}: {
  environments: Environment[];
  environmentId: string;
  serviceName: string;
  vaultId: string;
  vaultKey: CryptoKey;
  epoch: number;
  reload: () => Promise<void>;
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const [base] = useState(() => [...environments]);
  const selected = base.find((item) => item.id === environmentId)!;
  const [environmentIds, setEnvironmentIds] = useState(() => base.map((item) => item.id));
  const [collection, setCollection] = useState<{
    rows: Variable[];
    baseline: string[];
    ids: string[];
  } | null>(null);
  const [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false),
    [needsReload, setNeedsReload] = useState(false),
    [saved, setSaved] = useState(false);
  const [exit, setExit] = useState<'cancel' | 'reload' | null>(null);
  const [page, setPage] = useState(0);
  const focusId = useRef('');
  const root = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const memory = useVaultMemory(),
    unlocked = memory.key === vaultKey && memory.epoch === epoch;
  const variablesChanged = !!collection && !sameOrder(collection.ids, collection.baseline);
  const dirty =
    !saved &&
    (!sameOrder(
      environmentIds,
      base.map((item) => item.id),
    ) ||
      variablesChanged);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!unlocked) {
      setCollection(null);
      setExit(null);
      setMessage('');
      setError('');
    }
  }, [unlocked]);
  useEffect(() => {
    let active = true;
    if (!unlocked) return;
    void decryptVariables(vaultKey, vaultId, selected.id, selected.payload)
      .then((rows) => {
        vaultMemory.assert(vaultKey, epoch);
        if (!active) return;
        const ids = sortVariables(rows, readVariableSort(selected.id)).map((row) => row.id);
        setCollection({ rows, ids, baseline: [...ids] });
      })
      .catch(() => {
        if (active)
          setError('Unable to decrypt this environment. Cancel and reload the latest data.');
      });
    return () => {
      active = false;
    };
  }, [unlocked, vaultKey, vaultId, epoch, selected]);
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
    if (!focusId.current) return;
    const id = focusId.current;
    focusId.current = '';
    root.current
      ?.querySelector<HTMLElement>('[data-order-item="' + id + '"] [data-order-handle]')
      ?.focus();
  }, [environmentIds, collection, page]);
  const disabled = busy || needsReload || saved;
  function moveEnvironment(id: string, position: number) {
    if (disabled) return;
    const next = moveItem(environmentIds, id, position);
    if (sameOrder(next, environmentIds)) return;
    setEnvironmentIds(next);
    focusId.current = id;
    setMessage(
      'Moved ' + base.find((item) => item.id === id)!.name + ' to position ' + (position + 1) + '.',
    );
  }
  function moveVariable(id: string, position: number) {
    if (disabled || !collection) return;
    const next = moveItem(collection.ids, id, position);
    if (sameOrder(next, collection.ids)) return;
    setCollection({ ...collection, ids: next });
    setPage(Math.floor(position / 100));
    focusId.current = id;
    setMessage(
      'Moved ' +
        collection.rows.find((row) => row.id === id)!.key +
        ' to position ' +
        (position + 1) +
        '.',
    );
  }
  function requestClose() {
    if (!busy) {
      if (dirty) setExit('cancel');
      else onClose();
    }
  }
  async function refresh() {
    setBusy(true);
    try {
      await reload();
      vaultMemory.assert(vaultKey, epoch);
      if (alive.current) {
        notify('Latest data reloaded. Open Organize to start again.');
        onClose();
      }
    } catch {
      if (alive.current && vaultMemory.get().epoch === epoch)
        setError('Unable to reload. Check your connection; your draft is still available.');
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function save() {
    if (!collection || !dirty || disabled) return;
    setBusy(true);
    setError('');
    let committed = false;
    try {
      vaultMemory.assert(vaultKey, epoch);
      const byId = new Map(collection.rows.map((row) => [row.id, row]));
      const variable = variablesChanged
        ? {
            id: selected.id,
            revision: selected.revision,
            payload: await encryptVariables(
              vaultKey,
              vaultId,
              selected.id,
              collection.ids.map((id) => byId.get(id)!),
            ),
          }
        : undefined;
      vaultMemory.assert(vaultKey, epoch);
      await repository.organize({
        service_id: selected.service_id,
        expected: base.map(({ id, revision }) => ({ id, revision })),
        ids: environmentIds,
        variable,
      });
      committed = true;
      vaultMemory.assert(vaultKey, epoch);
      if (!alive.current) return;
      setSaved(true);
      if (variablesChanged) writeVariableSort(selected.id, 'custom');
      await reload();
      vaultMemory.assert(vaultKey, epoch);
      if (alive.current) {
        notify('Order saved. Variable order applies only to ' + selected.name + '.');
        onClose();
      }
    } catch (cause) {
      if (
        alive.current &&
        vaultMemory.get().key === vaultKey &&
        vaultMemory.get().epoch === epoch
      ) {
        setNeedsReload(true);
        setError(
          committed
            ? 'Order saved, but the latest data could not refresh. Reload to view the saved order.'
            : cause instanceof ConflictError
              ? 'These environments changed elsewhere. Your draft is preserved. Reload the latest data before trying again.'
              : 'Unable to confirm the save. Your draft is preserved. Reload the latest data before trying again.',
        );
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  if (!unlocked) return null;
  const variables = new Map(collection?.rows.map((row) => [row.id, row]) ?? []);
  const pageCount = Math.max(1, Math.ceil((collection?.ids.length ?? 0) / 100)),
    pageIndex = Math.min(page, pageCount - 1);
  return (
    <div
      className="environment-organizer"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !exit) {
          event.preventDefault();
          requestClose();
        }
      }}
    >
      <div className="page-heading">
        <div>
          <span className="eyebrow">{serviceName}</span>
          <h1>Organize environments and variables</h1>
          <p className="muted">Arrange environment tabs and the variables in {selected.name}.</p>
        </div>
      </div>
      <p id="organize-instructions" className="organize-instructions">
        <GripVertical size={17} /> Drag a six-dot handle, use arrow keys or Home/End, or open its
        move controls. Changes apply only after saving.
      </p>
      <div className="organize-environments" role="group" aria-label="Environment order">
        {environmentIds.map((id) => {
          const environment = base.find((item) => item.id === id)!;
          return (
            <div
              key={id}
              data-order-item={id}
              data-order-group="environments"
              className={'organize-environment' + (id === selected.id ? ' selected' : '')}
            >
              <ReorderHandle
                id={id}
                name={environment.name}
                group="environments"
                ids={environmentIds}
                disabled={disabled}
                onMove={moveEnvironment}
              />
              <span
                className={environment.name.toLowerCase() === 'production' ? 'danger-text' : ''}
              >
                {environment.name}
              </span>
            </div>
          );
        })}
      </div>
      <div className="organize-heading">
        <h2>Variables in {selected.name}</h2>
        <span className="muted">{collection?.ids.length ?? '—'} variables</span>
      </div>
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (dirty) setExit('reload');
              else void refresh();
            }}
          >
            Reload latest
          </Button>
        </div>
      )}
      {!collection ? (
        <p role="status">Preparing variable order…</p>
      ) : !collection.ids.length ? (
        <p className="muted">No variables yet. You can still organize the environment tabs.</p>
      ) : (
        <div className="organize-variable-list" aria-label={'Variable order in ' + selected.name}>
          {collection.ids.slice(pageIndex * 100, (pageIndex + 1) * 100).map((id) => {
            const row = variables.get(id)!;
            const index = collection.ids.indexOf(id);
            return (
              <div
                className="organize-variable-row"
                key={id}
                data-order-item={id}
                data-order-group="variables"
              >
                <ReorderHandle
                  id={id}
                  name={row.key}
                  group="variables"
                  ids={collection.ids}
                  disabled={disabled}
                  onMove={moveVariable}
                />
                <code>{row.key}</code>
                <span className="organize-masked">
                  <span aria-hidden="true">••••••••</span>
                  <span className="sr-only">Value hidden</span>
                </span>
                <div className="organize-arrows">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={'Move ' + row.key + ' earlier'}
                    disabled={disabled || index === 0}
                    onClick={() => moveVariable(id, index - 1)}
                  >
                    <ArrowUp size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={'Move ' + row.key + ' later'}
                    disabled={disabled || index === collection.ids.length - 1}
                    onClick={() => moveVariable(id, index + 1)}
                  >
                    <ArrowDown size={16} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {pageCount > 1 && (
        <nav className="comparison-pagination" aria-label="Variable order pages">
          <Button
            variant="outline"
            disabled={busy || pageIndex === 0}
            onClick={() => setPage(pageIndex - 1)}
          >
            Previous
          </Button>
          <span>
            Page {pageIndex + 1} of {pageCount}
          </span>
          <Button
            variant="outline"
            disabled={busy || pageIndex + 1 === pageCount}
            onClick={() => setPage(pageIndex + 1)}
          >
            Next
          </Button>
        </nav>
      )}
      <div className="organize-footer">
        <p role="status" aria-live="polite">
          {message || (dirty ? 'Unsaved order changes' : 'No order changes')}
        </p>
        <div>
          <Button variant="outline" disabled={busy} onClick={requestClose}>
            {saved ? 'Close' : 'Cancel'}
          </Button>
          <Button disabled={!collection || !dirty || disabled} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save order'}
          </Button>
        </div>
      </div>
      {exit && (
        <Dialog
          title="Discard unsaved order?"
          description="Your order changes have not been saved."
          open
          closeDisabled={busy}
          onOpenChange={(open) => {
            if (!open && !busy) setExit(null);
          }}
        >
          <div className="dialog-actions">
            <Button variant="outline" disabled={busy} onClick={() => setExit(null)}>
              Keep organizing
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                const action = exit;
                setExit(null);
                if (action === 'reload') void refresh();
                else onClose();
              }}
            >
              Discard changes
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
