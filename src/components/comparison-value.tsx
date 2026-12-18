import { Copy, Eye, EyeOff, Pencil } from 'lucide-react';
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
        className={
          'comparison-mobile-environment ' +
          (environment.name.toLowerCase() === 'production' ? 'comparison-production' : '')
        }
      >
        {environment.name}
      </strong>
      {variable ? (
        <>
          {revealed ? (
            <pre className="comparison-secret">{variable.value}</pre>
          ) : (
            <>
              <pre className="comparison-secret" aria-hidden="true">
                ••••••••••••
              </pre>
              <span className="sr-only">Value hidden</span>
            </>
          )}
          <p className="muted small">{revealed ? variable.note || 'No note' : 'Note hidden'}</p>
          <div className="comparison-actions">
            <Button
              size="icon"
              variant="ghost"
              disabled={busy}
              aria-label={
                (revealed ? 'Hide ' : 'Reveal ') + variable.key + ' in ' + environment.name
              }
              title={revealed ? 'Hide' : 'Reveal'}
              onClick={() => setRevealed(!revealed)}
            >
              {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={busy}
              title="Copy value"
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
              <Copy size={16} />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={busy}
              title="Edit"
              aria-label={'Edit ' + variable.key + ' in ' + environment.name}
              onClick={onEdit}
            >
              <Pencil size={16} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={
                'Use in ' + other.name + ': copy ' + variable.key + ' from ' + environment.name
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
