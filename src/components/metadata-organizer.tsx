import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Folder, Layers, GripVertical } from 'lucide-react';
import { moveItem, sameOrder } from '../lib/ordering';
import { ConflictError } from '../lib/repository';
import { useVaultMemory, vaultMemory } from '../lib/vault-memory';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { ReorderHandle } from './reorder-handle';
export interface OrganizerSession {
  vaultKey: CryptoKey;
  epoch: number;
  reload: () => Promise<void>;
  onClose: () => void;
  notify: (message: string) => void;
}
export function MetadataOrganizer({
  items,
  kind,
  description,
  onSave,
  vaultKey,
  epoch,
  reload,
  onClose,
  notify,
}: OrganizerSession & {
  items: { id: string; name: string }[];
  kind: 'project' | 'service';
  description: string;
  onSave: (expected: string[], ids: string[]) => Promise<void>;
}) {
  const plural = kind + 's',
    capital = kind === 'project' ? 'Project' : 'Service',
    Icon = kind === 'project' ? Folder : Layers;
  const [base] = useState(() => [...items]),
    [ids, setIds] = useState(() => items.map((item) => item.id));
  const [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [needsReload, setNeedsReload] = useState(false);
  const [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [exit, setExit] = useState<'cancel' | 'reload' | null>(null),
    [page, setPage] = useState(0);
  const root = useRef<HTMLDivElement>(null),
    alive = useRef(true),
    focus = useRef('');
  const memory = useVaultMemory(),
    unlocked = memory.key === vaultKey && memory.epoch === epoch;
  const dirty =
      !saved &&
      !sameOrder(
        ids,
        base.map((item) => item.id),
      ),
    disabled = busy || saved || needsReload;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!unlocked) {
      setExit(null);
      setMessage('');
      setError('');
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
    if (focus.current) {
      root.current
        ?.querySelector<HTMLElement>(
          '[data-order-item="' + focus.current + '"] [data-order-handle]',
        )
        ?.focus();
      focus.current = '';
    }
  }, [ids, page]);
  function move(id: string, position: number) {
    if (disabled) return;
    const next = moveItem(ids, id, position);
    if (sameOrder(next, ids)) return;
    setIds(next);
    setPage(Math.floor(position / 100));
    focus.current = id;
    setMessage(
      'Moved ' + base.find((item) => item.id === id)!.name + ' to position ' + (position + 1) + '.',
    );
  }
  function close() {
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
        notify('Latest ' + plural + ' loaded. Open Organize to start again.');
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
    if (!dirty || disabled) return;
    setBusy(true);
    setError('');
    let committed = false;
    try {
      vaultMemory.assert(vaultKey, epoch);
      await onSave(
        base.map((item) => item.id),
        ids,
      );
      committed = true;
      vaultMemory.assert(vaultKey, epoch);
      if (!alive.current) return;
      setSaved(true);
      await reload();
      vaultMemory.assert(vaultKey, epoch);
      if (alive.current) {
        notify(capital + ' order saved.');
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
            ? capital + ' order saved, but the latest data could not refresh. Reload to view it.'
            : cause instanceof ConflictError
              ? 'The ' +
                plural +
                ' changed elsewhere. Your draft is preserved. Reload before trying again.'
              : 'Unable to confirm the save. Your draft is preserved. Reload before trying again.',
        );
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  if (!unlocked) return null;
  const pageCount = Math.max(1, Math.ceil(ids.length / 100)),
    pageIndex = Math.min(page, pageCount - 1);
  return (
    <section
      className="project-organizer environment-organizer"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !exit) {
          event.preventDefault();
          close();
        }
      }}
    >
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Organize {plural}</h1>
          <p className="muted">{description}</p>
        </div>
      </div>
      <p id="organize-instructions" className="organize-instructions">
        <GripVertical size={17} />
        Drag a handle, use arrow keys or Home/End, or open its move controls. Your current {
          kind
        }{' '}
        stays selected.
      </p>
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
      <div className="organize-variable-list" aria-label={capital + ' order'}>
        {ids.slice(pageIndex * 100, (pageIndex + 1) * 100).map((id) => {
          const item = base.find((item) => item.id === id)!,
            index = ids.indexOf(id);
          return (
            <div
              className="organize-project-row"
              key={id}
              data-order-item={id}
              data-order-group={plural}
            >
              <ReorderHandle
                id={id}
                name={item.name}
                group={plural}
                ids={ids}
                disabled={disabled}
                onMove={move}
              />
              <Icon size={18} />
              <strong>{item.name}</strong>
              <div className="organize-arrows">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={'Move ' + item.name + ' earlier'}
                  disabled={disabled || index === 0}
                  onClick={() => move(id, index - 1)}
                >
                  <ArrowUp size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={'Move ' + item.name + ' later'}
                  disabled={disabled || index === ids.length - 1}
                  onClick={() => move(id, index + 1)}
                >
                  <ArrowDown size={16} />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {pageCount > 1 && (
        <nav className="comparison-pagination" aria-label={capital + ' order pages'}>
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
          <Button variant="outline" disabled={busy} onClick={close}>
            {saved ? 'Close' : 'Cancel'}
          </Button>
          <Button disabled={!dirty || disabled} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save order'}
          </Button>
        </div>
      </div>
      {exit && (
        <Dialog
          title={'Discard unsaved ' + kind + ' order?'}
          description="Leaving will discard your local order draft."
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
    </section>
  );
}
