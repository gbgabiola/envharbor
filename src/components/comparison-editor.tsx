import type { Environment, Variable } from '../lib/models';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
export interface ComparisonDraft {
  environment: Environment;
  rows: Variable[];
  variable: Variable;
  baseline: Variable;
  sourceName?: string;
}
export const draftChanged = (draft: ComparisonDraft) =>
  !draft.rows.some((row) => row.id === draft.baseline.id) ||
  draft.variable.value !== draft.baseline.value ||
  draft.variable.note !== draft.baseline.note;
export function ComparisonEditor({
  draft,
  busy,
  error,
  changed,
  onChange,
  onClose,
  onSave,
  onReload,
}: {
  draft: ComparisonDraft;
  busy: boolean;
  error: string;
  changed: boolean;
  onChange: (value: Variable) => void;
  onClose: () => void;
  onSave: () => void;
  onReload: () => void;
}) {
  const production = draft.environment.name.toLowerCase() === 'production';
  return (
    <Dialog
      title={
        (draft.rows.some((row) => row.key === draft.variable.key) ? 'Edit ' : 'Add ') +
        draft.variable.key +
        ' in ' +
        draft.environment.name
      }
      description={
        draft.sourceName
          ? 'Review the value and note copied from ' +
            draft.sourceName +
            ' before confirming the destination.'
          : 'Save this variable to the named environment.'
      }
      open
      closeDisabled={busy}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && changed) onSave();
        }}
      >
        <p className={'comparison-destination ' + (production ? 'comparison-production' : '')}>
          Destination: <strong>{draft.environment.name}</strong>
          {production ? ' · Production environment' : ''}
        </p>
        {changed && <p role="status">Unsaved changes</p>}
        <label>
          Variable name
          <input value={draft.variable.key} readOnly autoComplete="off" />
        </label>
        <label>
          Value
          <textarea
            aria-label="Value"
            autoFocus
            rows={6}
            maxLength={1048576}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            value={draft.variable.value}
            onChange={(event) => onChange({ ...draft.variable, value: event.target.value })}
          />
        </label>
        <label>
          Note
          <textarea
            aria-label="Note"
            rows={3}
            maxLength={10000}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            value={draft.variable.note}
            onChange={(event) => onChange({ ...draft.variable, note: event.target.value })}
          />
        </label>
        {error && (
          <div>
            <p role="alert" className="error">
              {error}
            </p>
            <Button type="button" variant="outline" disabled={busy} onClick={onReload}>
              Reload latest
            </Button>
          </div>
        )}
        <div className="dialog-actions comparison-save-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !changed}>
            {busy
              ? 'Saving…'
              : draft.sourceName
                ? 'Review copy to ' + draft.environment.name
                : 'Save to ' + draft.environment.name}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
