import { useRef, useState } from 'react';
import { Anchor, KeyRound, ShieldCheck, Download, LockKeyhole } from 'lucide-react';
import type { Profile, VaultState } from '../lib/models';
import type { createVault } from '../lib/crypto';
import { repository } from '../lib/repository';
import { downloadFile } from '../lib/utils';
import { demoMode } from '../lib/backend';
import { vaultMemory } from '../lib/vault-memory';
import { Button } from './ui/button';

export function VaultAccess({
  state,
  reload,
  epoch,
}: {
  state: VaultState | null;
  reload: () => Promise<void>;
  epoch: number;
}) {
  const [pending, setPending] = useState<Awaited<ReturnType<typeof createVault>> | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [backedUp, setBackedUp] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const reset = () => form.current?.reset();
  async function submit(values: { credential: string; passphrase: string }) {
    if (!state) return;
    setBusy(true);
    setError('');
    try {
      const { createVault, recoverVault, unlockVault } = await import('../lib/crypto');
      if (state.profile) {
        let key: CryptoKey;
        if (recovering) {
          const recovered = await recoverVault(state.profile, values.credential, values.passphrase);
          if (vaultMemory.get().epoch !== epoch) return;
          await repository.updateProfile(recovered.profile, state.vaultRevision);
          key = recovered.key;
          await reload();
        } else key = await unlockVault(state.profile, values.credential);
        reset();
        vaultMemory.unlock(key, epoch);
      } else {
        const result = await createVault(values.credential);
        if (vaultMemory.get().epoch !== epoch) return;
        reset();
        setPending(result);
      }
    } catch (e) {
      reset();
      setError(e instanceof Error ? e.message : 'Unable to unlock the vault.');
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    if (!state || !pending || !confirmed || !backedUp) return;
    setBusy(true);
    setError('');
    try {
      if (vaultMemory.get().epoch !== epoch) return;
      await repository.create(pending.profile);
      vaultMemory.unlock(pending.key, epoch);
      setPending(null);
      await reload();
    } catch {
      setError('Unable to save the vault. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  }
  async function initialBackup(profile: Profile, key: CryptoKey) {
    if (!state) return;
    try {
      const { createBackup } = await import('../lib/backup');
      const backup = await createBackup({ ...state, profile }, key);
      if (vaultMemory.get().epoch !== epoch) return;
      downloadFile('envharbor-initial.envharbor', JSON.stringify(backup));
      setBackedUp(true);
    } catch {
      setError('Unable to prepare the initial backup. Retry before continuing.');
    }
  }
  return (
    <main className="access-page">
      <div className="access-brand">
        <Anchor />
        <span>EnvHarbor</span>
      </div>
      <section className="access-card">
        <div className="access-icon">
          <LockKeyhole size={28} />
        </div>
        <span className="eyebrow">
          {pending ? 'SAVE YOUR RECOVERY KIT' : 'YOUR SECRETS STAY YOURS'}
        </span>
        <h1>
          {pending
            ? 'Keep a way back in.'
            : !state
              ? 'Welcome to your harbor.'
              : state.profile
                ? recovering
                  ? 'Recover your vault.'
                  : 'Welcome to your harbor.'
                : 'Create your personal vault.'}
        </h1>
        {pending ? (
          <>
            <p className="muted">
              Save this recovery key outside EnvHarbor. It can unlock your vault if you forget your
              passphrase.
            </p>
            <label>
              Recovery key
              <textarea readOnly className="mono" value={pending.recoveryKey} rows={3} />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I saved my recovery key somewhere safe.
            </label>
            <Button
              variant="outline"
              onClick={() => void initialBackup(pending.profile, pending.key)}
            >
              <Download size={16} />
              {backedUp ? 'Download backup again' : 'Download initial encrypted backup'}
            </Button>
            <p className="muted small">
              Check that your browser saved the backup before continuing.
            </p>
            <Button disabled={!confirmed || !backedUp || busy} onClick={() => void finish()}>
              {busy ? 'Creating vault…' : 'Open my vault'}
            </Button>
          </>
        ) : (
          <form
            ref={form}
            onSubmit={(event) => {
              event.preventDefault();
              if (busy) return;
              const fields = new FormData(event.currentTarget);
              void submit({
                credential: String(fields.get('credential') ?? ''),
                passphrase: String(fields.get('passphrase') ?? ''),
              });
            }}
          >
            <p className="muted">
              {!state || state.profile
                ? 'Your account is verified. Unlock your encrypted data with your master passphrase.'
                : 'Use a unique passphrase of at least 16 characters. It never leaves your browser.'}
            </p>
            {demoMode && (
              <div className="notice">
                Synthetic demo · memory only
                <br />
                Passphrase: <code>envharbor demo passphrase</code>
              </div>
            )}
            <label>
              {recovering ? 'Recovery key' : 'Master passphrase'}
              <input
                type="password"
                autoComplete={!state ? 'off' : state.profile ? 'current-password' : 'new-password'}
                disabled={!state || busy}
                name="credential"
                required
                minLength={!state || recovering || state.profile ? undefined : 16}
              />
            </label>
            {recovering && (
              <label>
                New master passphrase
                <input
                  type="password"
                  autoComplete="new-password"
                  name="passphrase"
                  minLength={16}
                  required
                />
              </label>
            )}
            <Button disabled={!state || busy} type="submit">
              <KeyRound size={16} />
              {!state
                ? 'Loading vault…'
                : busy
                  ? 'Working securely…'
                  : !state
                    ? 'Welcome to your harbor.'
                    : state.profile
                      ? recovering
                        ? 'Recover and unlock'
                        : 'Unlock vault'
                      : 'Create vault'}
            </Button>
            {(!state || state.profile) && (
              <Button
                type="button"
                variant="ghost"
                disabled={!state || busy}
                onClick={() => {
                  setRecovering(!recovering);
                  reset();
                  setError('');
                }}
              >
                {recovering ? 'Use master passphrase' : 'Use a recovery key'}
              </Button>
            )}
          </form>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <p className="security-caption">
          <ShieldCheck size={16} />
          Browser encryption · Automatic locking
        </p>
        <a className="text-link" href="/offline-reader.html">
          Open offline backup reader
        </a>
      </section>
      <span className="access-foot">Your projects. Your variables. One vault.</span>
    </main>
  );
}
