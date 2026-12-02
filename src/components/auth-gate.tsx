import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Anchor, LogIn, ShieldCheck, RefreshCw } from 'lucide-react';
import { api, BackendError, demoMode, signOut } from '../lib/backend';
import { vaultMemory } from '../lib/vault-memory';
import { preloadVault } from '../lib/vault-preload';
import { Button } from './ui/button';

interface Session {
  userId: string;
  owner: boolean;
  enrolled: boolean;
  verified: boolean;
}
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'signin' | 'mfa' | 'denied' | 'ready' | 'error'>(
    demoMode ? 'ready' : 'loading',
  );
  const wasReady = useRef(false);
  const [session, setSession] = useState<Session | null>(null);
  const refresh = useCallback(async () => {
    try {
      const current = await api<Session | null>('session');
      if (!current) {
        vaultMemory.lock(false);
        wasReady.current = false;
        setSession(null);
        setStatus('signin');
        return;
      }
      setSession(current);
      const next = !current.owner ? 'denied' : !current.verified ? 'mfa' : 'ready';
      if (next !== 'ready') vaultMemory.lock(false);
      if (next === 'ready' && !wasReady.current) preloadVault();
      wasReady.current = next === 'ready';
      setStatus(next);
    } catch (error) {
      vaultMemory.lock(false);
      wasReady.current = false;
      setSession(null);
      setStatus(error instanceof BackendError && error.status === 401 ? 'signin' : 'error');
    }
  }, []);
  useEffect(() => {
    if (demoMode) return;
    void refresh();
    const update = () => void refresh();
    const channel = new BroadcastChannel('envharbor-auth');
    channel.onmessage = () => {
      vaultMemory.lock(false);
      void refresh();
    };
    window.addEventListener('envharbor:auth', update);
    window.addEventListener('focus', update);
    return () => {
      channel.close();
      window.removeEventListener('envharbor:auth', update);
      window.removeEventListener('focus', update);
    };
  }, [refresh]);
  if (status === 'ready') return children;
  return (
    <main className="access-page">
      <div className="access-brand">
        <Anchor />
        <span>EnvHarbor</span>
      </div>
      <section className="access-card">
        <span className="eyebrow">YOUR PERSONAL CONFIGURATION VAULT</span>
        <h1>
          {status === 'mfa'
            ? 'One more layer of security.'
            : status === 'denied'
              ? 'This vault is private.'
              : status === 'error'
                ? 'Unable to reach your vault.'
                : 'A safe harbor for your secrets.'}
        </h1>
        {status === 'mfa' ? (
          <Mfa enrolled={session!.enrolled} onVerified={refresh} />
        ) : status === 'denied' ? (
          <>
            <p className="muted">This GitHub account is not provisioned as the vault owner.</p>
            <Button
              variant="outline"
              onClick={() => void signOut().catch(() => setStatus('error'))}
            >
              Sign out
            </Button>
          </>
        ) : status === 'error' ? (
          <>
            <p className="muted">
              Check the backend connection and setup. Your data remains encrypted; you can open your
              downloaded backups with the offline reader.
            </p>
            <Button onClick={() => void refresh()}>
              <RefreshCw size={16} />
              Retry
            </Button>
          </>
        ) : (
          <>
            <p className="muted">
              Your projects. Your variables. One vault. Sign in, verify your identity, and unlock
              with your master passphrase.
            </p>
            <Button
              disabled={status === 'loading'}
              onClick={() =>
                void api<{ url: string }>('auth/sign-in/social', {
                  provider: 'github',
                  callbackURL: window.location.origin,
                })
                  .then((result) => {
                    window.location.assign(result.url);
                  })
                  .catch(() => setStatus('error'))
              }
            >
              <LogIn size={18} />
              {status === 'loading' ? (
                <span role="status">Checking your session…</span>
              ) : (
                'Continue with GitHub'
              )}
            </Button>
            <p className="security-caption">
              <ShieldCheck size={16} />
              Encrypted in your browser. Unlocked only by you.
            </p>
          </>
        )}
        <a href="/offline-reader.html" className="text-link">
          Open offline backup reader
        </a>
      </section>
      <span className="access-foot">EnvHarbor · v{__APP_VERSION__}</span>
    </main>
  );
}
function Mfa({ enrolled, onVerified }: { enrolled: boolean; onVerified: () => Promise<void> }) {
  const [uri, setUri] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [recover, setRecover] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  async function enroll() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ totpURI: string; backupCodes: string[] }>('mfa/enroll', {});
      setUri(result.totpURI);
      setBackupCodes(result.backupCodes);
      const { toDataURL } = await import('qrcode');
      setQr(await toDataURL(result.totpURI));
    } catch {
      setError('Unable to enroll. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        void api(recover ? 'mfa/recover' : 'mfa/verify', { code })
          .then(async () => {
            setCode('');
            setUri('');
            setQr('');
            setBackupCodes([]);
            await onVerified();
          })
          .catch(() => {
            setCode('');
            setError('Verification failed. Use a fresh code and retry.');
          })
          .finally(() => setBusy(false));
      }}
    >
      <p className="muted">
        Verify with your authenticator after each GitHub sign-in. Account recovery codes are
        separate from your encrypted vault recovery key.
      </p>
      {!enrolled && !uri ? (
        <Button type="button" disabled={busy} onClick={() => void enroll()}>
          Set up authenticator
        </Button>
      ) : (
        <>
          {uri && (
            <>
              {qr && <img className="mfa-qr" src={qr} alt="Scan with your authenticator app" />}
              <label>
                Manual setup key
                <input readOnly value={new URL(uri).searchParams.get('secret') ?? ''} />
              </label>
              <label>
                Account recovery codes
                <textarea readOnly value={backupCodes.join('\n')} />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={saved}
                  onChange={(event) => setSaved(event.target.checked)}
                />
                I saved my account recovery codes outside EnvHarbor.
              </label>
            </>
          )}
          <label>
            {recover ? 'Account recovery code' : 'Authentication code'}
            <input
              autoComplete="one-time-code"
              inputMode={recover ? 'text' : 'numeric'}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
            />
          </label>
          <Button disabled={busy || !code || Boolean(uri && !saved)}>
            {busy ? 'Verifying…' : 'Verify and continue'}
          </Button>
          {enrolled && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setRecover(!recover);
                setCode('');
              }}
            >
              {recover ? 'Use authenticator' : 'Use an account recovery code'}
            </Button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <Button
        type="button"
        variant="ghost"
        onClick={() => void signOut().catch(() => setError('Unable to sign out. Retry.'))}
      >
        Sign out
      </Button>
    </form>
  );
}
