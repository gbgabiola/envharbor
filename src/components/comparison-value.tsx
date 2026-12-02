import { useEffect, useState } from 'react';
import type { Environment, Variable } from '../lib/models';
import { Button } from './ui/button';

export function ComparisonValue({
  environment,
  variable,
  other,
  busy,
  onEdit,
  onTransfer,
  onNotice,
}: {
  environment: Environment;
  variable?: Variable;
  other: Environment;
  busy: boolean;
  onEdit: () => void;
  onTransfer: () => void;
  onNotice: (message: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!revealed) return;
    const hide = () => setRevealed(false);
    const timeout = setTimeout(hide, 15000);
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('blur', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [revealed]);
  return (
    <div className="comparison-value">
      <strong
        className={environment.name.toLowerCase() === 'production' ? 'comparison-production' : ''}
      >
        {environment.name}
      </strong>
      {variable ? (
        <>
          <pre className="comparison-secret">{revealed ? variable.value : '••••••••••••'}</pre>
          <p className="muted small">{revealed ? variable.note || 'No note' : 'Note hidden'}</p>
          <div className="comparison-actions">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={
                (revealed ? 'Hide ' : 'Reveal ') + variable.key + ' in ' + environment.name
              }
              onClick={() => setRevealed(!revealed)}
            >
              {revealed ? 'Hide' : 'Reveal'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={'Copy value of ' + variable.key + ' in ' + environment.name}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(variable.value);
                  onNotice(
                    'Value copied from ' + environment.name + '. Your clipboard contains a secret.',
                  );
                } catch {
                  onNotice('Clipboard unavailable. Reveal the value to copy it manually.');
                }
              }}
            >
              Copy value
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={'Edit ' + variable.key + ' in ' + environment.name}
              onClick={onEdit}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={
                'Copy ' + variable.key + ' from ' + environment.name + ' to ' + other.name
              }
              onClick={onTransfer}
            >
              Use in {other.name}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Missing</p>
          <Button size="sm" variant="outline" disabled={busy} onClick={onEdit}>
            Add in {environment.name}
          </Button>
        </>
      )}
    </div>
  );
}
