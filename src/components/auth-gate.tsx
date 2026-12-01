import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Anchor, LogIn, ShieldCheck, RefreshCw } from 'lucide-react';
import { supabase, demoMode } from '../lib/supabase';
import { vaultMemory } from '../lib/vault-memory';
import { Button } from './ui/button';

export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'signin' | 'mfa' | 'denied' | 'ready' | 'error'>(
    demoMode ? 'ready' : 'loading',
  );
  const [userId, setUserId] = useState('');
  const refresh = useCallback(async () => {
    if (!supabase) {
      setStatus('signin');
      return;
    }
    try {
      const session = await supabase.auth.getSession();
      if (session.error) throw session.error;
      if (!session.data.session) {
        vaultMemory.lock(false);
        setStatus('signin');
        return;
      }
      setUserId(session.data.session.user.id);
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance.error) throw assurance.error;
      if (assurance.data.currentLevel !== 'aal2' || assurance.data.nextLevel !== 'aal2') {
        vaultMemory.lock(false);
        setStatus('mfa');
        return;
      }
      const access = await supabase.rpc('vault_access');
      if (access.error) throw access.error;
      if (!access.data) vaultMemory.lock(false);
      setStatus(access.data ? 'ready' : 'denied');
    } catch {
      vaultMemory.lock(false);
      setStatus('error');
    }
  }, []);
  useEffect(() => {
    if (demoMode) return;
    let alive = true;
    void refresh();
    const subscription = supabase?.auth.onAuthStateChange(() => {
      setTimeout(() => {
        if (alive) void refresh();
      }, 0);
    });
    return () => {
      alive = false;
      subscription?.data.subscription.unsubscribe();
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
        {status === 'loading' ? (
          <p role="status">Checking your session…</p>
        ) : status === 'mfa' ? (
          <Mfa onVerified={refresh} />
        ) : status === 'denied' ? (
          <>
            <p className="muted">
              This account has not been provisioned as the vault owner. An administrator must add
              your Supabase user ID to the owner allowlist.
            </p>
            <label>
              Your user ID
              <input readOnly value={userId} />
            </label>
            <Button variant="outline" onClick={() => void supabase?.auth.signOut()}>
              Sign out
            </Button>
          </>
        ) : status === 'error' ? (
          <>
            <p className="muted">
              Your data remains encrypted. Retry when the connection is available, or use the
              offline backup reader.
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
            {supabase ? (
              <Button
                onClick={() => {
                  void supabase!.auth
                    .signInWithOAuth({
                      provider: 'github',
                      options: { redirectTo: window.location.origin },
                    })
                    .then((result) => {
                      if (result.error) setStatus('error');
                    })
                    .catch(() => setStatus('error'));
                }}
              >
                <LogIn size={18} />
                Continue with GitHub
              </Button>
            ) : (
              <div className="notice">
                <strong>Connect Supabase to get started</strong>
                <p>
                  Configure the project URL and publishable key using the setup guide. Access stays
                  disabled until the backend is connected.
                </p>
              </div>
            )}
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
function Mfa({ onVerified }: { onVerified: () => Promise<void> }) {
  const [factors, setFactors] = useState<{ id: string; friendly_name?: string }[]>([]);
  const [factorId, setFactorId] = useState('');
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    void supabase!.auth.mfa
      .listFactors()
      .then((result) => {
        if (!alive) return;
        if (result.error) setError('Unable to load authentication factors.');
        else {
          setFactors(result.data.totp);
          setFactorId(result.data.totp[0]?.id ?? '');
        }
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setError('Unable to load authentication factors.');
      });
    return () => {
      alive = false;
    };
  }, []);
  async function enroll() {
    setBusy(true);
    setError('');
    try {
      // Remove abandoned unverified enrollments before starting a fresh one.
      const result = await supabase!.auth.mfa.listFactors();
      if (result.error) throw result.error;
      for (const factor of result.data.all.filter(
        (f) => f.status === 'unverified' && f.factor_type === 'totp',
      )) {
        const removed = await supabase!.auth.mfa.unenroll({ factorId: factor.id });
        if (removed.error) throw removed.error;
      }
      const next = await supabase!.auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'EnvHarbor',
        friendlyName: 'EnvHarbor authenticator',
      });
      if (next.error) throw next.error;
      setFactorId(next.data.id);
      setQr(next.data.totp.qr_code);
      setSecret(next.data.totp.secret);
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
        void (async () => {
          try {
            const result = await supabase!.auth.mfa.challengeAndVerify({ factorId, code });
            if (result.error) throw result.error;
            setCode('');
            setSecret('');
            setQr('');
            await onVerified();
          } catch {
            setCode('');
            setError('Verification failed. Use a fresh six-digit code and retry.');
          } finally {
            setBusy(false);
          }
        })();
      }}
    >
      <p className="muted">
        Use an authenticator app to verify your identity. MFA is required for every vault session.
      </p>
      {!loaded ? (
        <p role="status">Loading factors…</p>
      ) : !factorId ? (
        <Button type="button" disabled={busy} onClick={() => void enroll()}>
          Set up authenticator
        </Button>
      ) : (
        <>
          {factors.length > 1 && (
            <label>
              Authenticator
              <select value={factorId} onChange={(e) => setFactorId(e.target.value)}>
                {factors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.friendly_name ?? 'Authenticator'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {qr && (
            <>
              <img className="mfa-qr" src={qr} alt="Scan with your authenticator app" />
              <label>
                Manual setup key
                <input readOnly value={secret} />
              </label>
            </>
          )}
          <label>
            Authentication code
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              required
            />
          </label>
          <Button disabled={busy || code.length !== 6}>
            {busy ? 'Verifying…' : 'Verify and continue'}
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <Button type="button" variant="ghost" onClick={() => void supabase!.auth.signOut()}>
        Sign out
      </Button>
    </form>
  );
}
