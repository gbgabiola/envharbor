import { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  GripVertical,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Empty } from './empty';
import { vaultMemory } from '../lib/vault-memory';
import { repository, ConflictError } from '../lib/repository';
import { decryptVariables, encryptVariables } from '../lib/crypto';
import { mergeImport, parseEnv, serializeEnv } from '../lib/dotenv';
import { downloadFile, fileText } from '../lib/utils';
import {
  readVariableSort,
  sortVariables,
  writeVariableSort,
  type VariableSort,
} from '../lib/ordering';
import { variableSchema, type Variable, type Environment } from '../lib/models';

export function Variables({
  environment,
  vaultId,
  vaultKey,
  epoch,
  reload,
  notify,
  onRename,
  onDelete,
  onOrganize,
}: {
  environment: Environment;
  vaultId: string;
  vaultKey: CryptoKey;
  epoch: number;
  reload: () => Promise<void>;
  notify: (text: string) => void;
  onRename: () => void;
  onDelete: () => void;
  onOrganize: () => void;
}) {
  const [rows, setRows] = useState<Variable[] | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<VariableSort>(() => readVariableSort(environment.id));
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Variable | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Variable | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [more, setMore] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let alive = true;
    void decryptVariables(vaultKey, vaultId, environment.id, environment.payload)
      .then((result) => {
        if (alive) {
          vaultMemory.assert(vaultKey, epoch);
          setRows(result);
        }
      })
      .catch(() => {
        if (alive) setError('Unable to decrypt this environment. Check your backup or retry.');
      });
    return () => {
      alive = false;
    };
  }, [vaultKey, vaultId, environment, epoch, refreshKey]);
  async function save(next: Variable[]) {
    setBusy(true);
    setError('');
    try {
      const payload = await encryptVariables(vaultKey, vaultId, environment.id, next);
      vaultMemory.assert(vaultKey, epoch);
      await repository.saveEnvironment(environment.id, environment.revision, payload);
      setEditing(null);
      setDeleting(null);
      setImporting(false);
      setRows(null);
      await reload();
      notify('Variables saved securely.');
    } catch (e) {
      if (e instanceof ConflictError) {
        setConflict(true);
        setEditing(null);
        setDeleting(null);
        setImporting(false);
      }
      setError(e instanceof Error ? e.message : 'Unable to save variables.');
    } finally {
      setBusy(false);
    }
  }
  const visible = sortVariables(rows ?? [], sort).filter((row) =>
    row.key.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="variables-section">
      <div className="variables-title">
        <div>
          <h2>Environment variables</h2>
          <span className="count-badge">{rows?.length ?? '—'}</span>
        </div>
        <div className="variables-heading-actions">
          <Button
            variant="outline"
            size="sm"
            disabled={!rows || busy || conflict}
            onClick={onOrganize}
          >
            <GripVertical size={16} />
            Organize
          </Button>
          <div className="relative">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Environment actions"
              onClick={() => setMore(!more)}
            >
              <MoreHorizontal size={20} />
            </Button>
            {more && (
              <div className="action-menu">
                <button
                  onClick={() => {
                    setMore(false);
                    onRename();
                  }}
                >
                  <Pencil size={15} />
                  Rename environment
                </button>
                <button
                  className="danger-text"
                  onClick={() => {
                    setMore(false);
                    onDelete();
                  }}
                >
                  <Trash2 size={15} />
                  Delete environment
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <p className="muted variables-description">
        Manage the configuration for <strong>{environment.name}</strong>. Values are hidden by
        default.
      </p>
      {environment.name.toLowerCase() === 'production' && (
        <div className="production-notice">
          <ShieldCheck size={16} />
          Production environment · double-check changes before saving.
        </div>
      )}
      <div className="variables-toolbar">
        <label className="search-input">
          <Search size={17} />
          <input
            aria-label="Search variable names"
            placeholder="Search variable names…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="variables-sort">
          <span className="sr-only">Sort variables</span>
          <select
            aria-label="Sort variables"
            value={sort}
            disabled={!rows || busy}
            onChange={(event) => {
              const value = event.target.value as VariableSort;
              setSort(value);
              writeVariableSort(environment.id, value);
            }}
          >
            <option value="name-asc">Name A–Z</option>
            <option value="name-desc">Name Z–A</option>
            <option value="custom">Custom order</option>
          </select>
        </label>
        <div className="toolbar-buttons">
          <Button
            variant="outline"
            size="sm"
            disabled={!rows || conflict}
            onClick={() => setImporting(true)}
          >
            <Upload size={16} />
            Import .env
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!rows || conflict}
            onClick={() => setExporting(true)}
          >
            <Download size={16} />
            Export
          </Button>
          <Button size="sm" disabled={!rows || conflict} onClick={() => setEditing('new')}>
            <Plus size={16} />
            Add variable
          </Button>
        </div>
      </div>
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRows(null);
              setError('');
              setConflict(false);
              setRefreshKey((n) => n + 1);
              void reload().catch(() => setError('Unable to reload. Check your connection.'));
            }}
          >
            Reload latest
          </Button>
        </div>
      )}
      {!rows ? (
        <p className="loading-variables" role="status">
          {error ? 'Variables are unavailable.' : 'Decrypting your variables…'}
        </p>
      ) : !rows.length ? (
        <Empty
          icon="variable"
          title="A clean slate for this environment."
          description="Add a variable or import an existing .env file to get started."
        />
      ) : (
        <div className="variable-table">
          <div className="table-header">
            <span>VARIABLE NAME</span>
            <span>VALUE</span>
            <span className="table-actions-label">ACTIONS</span>
          </div>
          {visible.length ? (
            visible.map((row) => (
              <VariableRow
                key={row.id}
                row={row}
                disabled={busy || conflict}
                onEdit={() => setEditing(row)}
                onDelete={() => setDeleting(row)}
                notify={notify}
              />
            ))
          ) : (
            <div className="no-results">No variable names match your search.</div>
          )}
        </div>
      )}
      <div className="table-footer">
        <span>
          {rows ? visible.length + ' of ' + rows.length + ' variables' : 'Encrypted storage'}
        </span>
        <span>
          <LockKeyhole size={13} />
          AES-256-GCM
        </span>
      </div>
      <VariableForm
        key={editing === 'new' ? 'new' : (editing?.id ?? 'closed')}
        variable={editing}
        rows={rows ?? []}
        busy={busy}
        onClose={() => setEditing(null)}
        onSave={(row) =>
          save(
            editing === 'new'
              ? [...(rows ?? []), row]
              : (rows ?? []).map((v) => (v.id === row.id ? row : v)),
          )
        }
      />
      <ImportDialog
        open={importing}
        onClose={() => setImporting(false)}
        rows={rows ?? []}
        busy={busy}
        onSave={save}
      />
      <Dialog
        title="Export plaintext variables?"
        description="This download contains unencrypted secrets. Keep it out of Git, shared folders, and chat attachments."
        open={exporting}
        onOpenChange={setExporting}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setExporting(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (rows) {
                vaultMemory.assert(vaultKey, epoch);
                downloadFile('.env', serializeEnv(rows), 'text/plain');
                setExporting(false);
                notify('Plaintext export prepared. Store it carefully.');
              }
            }}
          >
            Download plaintext .env
          </Button>
        </div>
      </Dialog>
      <Dialog
        title="Delete variable?"
        description="The variable is permanently removed from this environment."
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <p>
          Delete <code>{deleting?.key}</code>?
        </p>
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setDeleting(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => void save((rows ?? []).filter((v) => v.id !== deleting?.id))}
          >
            Delete variable
          </Button>
        </div>
      </Dialog>
    </section>
  );
}
function VariableRow({
  row,
  disabled,
  onEdit,
  onDelete,
  notify,
}: {
  row: Variable;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
  notify: (text: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(false), 15_000);
    const hide = () => {
      if (document.hidden) setRevealed(false);
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [revealed]);
  return (
    <div className="variable-row">
      <div className="variable-key">
        <FileKey2 size={16} />
        <div>
          <code>{row.key}</code>
          {row.note && <p>{row.note}</p>}
        </div>
      </div>
      <div className={'variable-value ' + (revealed ? 'revealed' : '')}>
        <code>{revealed ? row.value || '(empty)' : '••••••••••••••••'}</code>
      </div>
      <div className="row-actions">
        <Button
          variant="ghost"
          size="icon"
          aria-label={(revealed ? 'Hide ' : 'Reveal ') + row.key}
          onClick={() => setRevealed(!revealed)}
        >
          {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={'Copy ' + row.key}
          onClick={() => {
            void navigator.clipboard
              .writeText(row.value)
              .then(() => notify('Value copied. Your clipboard now contains a secret.'))
              .catch(() =>
                notify('Clipboard access failed. Reveal the value to copy it manually.'),
              );
          }}
        >
          <Copy size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={'Edit ' + row.key}
          onClick={onEdit}
        >
          <Pencil size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={'Delete ' + row.key}
          onClick={onDelete}
        >
          <Trash2 size={16} />
        </Button>
      </div>
    </div>
  );
}
function VariableForm({
  variable,
  rows,
  busy,
  onClose,
  onSave,
}: {
  variable: Variable | 'new' | null;
  rows: Variable[];
  busy: boolean;
  onClose: () => void;
  onSave: (row: Variable) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<Variable>({
    resolver: zodResolver(variableSchema),
    defaultValues:
      variable && variable !== 'new'
        ? variable
        : { id: crypto.randomUUID(), key: '', value: '', note: '' },
  });
  return (
    <Dialog
      title={variable === 'new' ? 'Add variable' : 'Edit variable'}
      description="The name, value, and note are encrypted together before saving."
      open={!!variable}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      drawer
    >
      <form
        onSubmit={handleSubmit(async (row) => {
          if (busy || !isDirty) return;
          if (rows.some((v) => v.key === row.key && v.id !== row.id)) {
            setError('key', { message: 'This variable name already exists.' });
            return;
          }
          await onSave(row);
        })}
      >
        <input type="hidden" {...register('id')} />
        <label>
          Variable name
          <input
            autoFocus
            className="mono"
            placeholder="DATABASE_URL"
            autoComplete="off"
            spellCheck={false}
            {...register('key')}
          />
          {errors.key && (
            <span role="alert" className="error">
              {errors.key.message}
            </span>
          )}
        </label>
        <label>
          Value
          <textarea
            className="mono"
            rows={8}
            autoComplete="off"
            spellCheck={false}
            {...register('value')}
          />
          {errors.value && (
            <span role="alert" className="error">
              {errors.value.message}
            </span>
          )}
        </label>
        <label>
          Note <span className="muted">(optional)</span>
          <textarea rows={3} {...register('note')} />
          {errors.note && (
            <span role="alert" className="error">
              {errors.note.message}
            </span>
          )}
        </label>
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !isDirty}>{busy ? 'Encrypting…' : 'Save variable'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
function ImportDialog({
  open,
  onClose,
  rows,
  busy,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  rows: Variable[];
  busy: boolean;
  onSave: (rows: Variable[]) => Promise<void>;
}) {
  const [incoming, setIncoming] = useState<Variable[] | null>(null);
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) {
      setIncoming(null);
      setReplace(false);
      setError('');
    }
  }, [open]);
  const hasChanges = Boolean(
    incoming?.some((row) => {
      const existing = rows.find((current) => current.key === row.key);
      return !existing || (replace && row.value !== existing.value);
    }),
  );
  const conflicts = incoming?.filter((v) => rows.some((row) => row.key === v.key)) ?? [];
  return (
    <Dialog
      title="Import environment variables"
      description="Files are parsed locally. Nothing is sent until you confirm the import."
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <label>
        .env file
        <input
          type="file"
          accept=".env,text/plain"
          onChange={(event) => {
            setIncoming(null);
            setError('');
            const file = event.target.files?.[0];
            if (file)
              void fileText(file, 1_048_576)
                .then((text) => setIncoming(parseEnv(text)))
                .catch((e) => setError(e instanceof Error ? e.message : 'Invalid file.'));
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {incoming && (
        <>
          <p>
            {incoming.length} variables found · {conflicts.length} existing names
          </p>
          <div className="import-preview">
            {incoming.map((row) => (
              <div key={row.id}>
                <code>{row.key}</code>
                <span className="tag">
                  {rows.some((v) => v.key === row.key)
                    ? replace
                      ? 'Replace'
                      : 'Keep existing'
                    : 'New'}
                </span>
              </div>
            ))}
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={replace}
              onChange={(e) => setReplace(e.target.checked)}
            />
            Replace values for existing variable names
          </label>
        </>
      )}
      <div className="dialog-actions">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={busy || !hasChanges}
          onClick={() => {
            if (!busy && hasChanges && incoming) void onSave(mergeImport(rows, incoming, replace));
          }}
        >
          {busy ? 'Importing…' : 'Import variables'}
        </Button>
      </div>
    </Dialog>
  );
}
