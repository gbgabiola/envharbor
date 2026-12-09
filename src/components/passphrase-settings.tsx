import { useRef, useState } from 'react';
import type { VaultState } from '../lib/models';
import { repository } from '../lib/repository';
import { vaultMemory } from '../lib/vault-memory';
import { Button } from './ui/button';
export function PassphraseSettings({
  state,
  vaultKey,
  epoch,
}: {
  state: VaultState;
  vaultKey: CryptoKey;
  epoch: number;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [valid, setValid] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [uncertain, setUncertain] = useState(false);
  async function submit() {
    if (busy || uncertain || !form.current || !state.profile) return;
    const fields = new FormData(form.current),
      current = String(fields.get('current')),
      next = String(fields.get('next')),
      confirm = String(fields.get('confirm'));
    setError('');
    if (next !== confirm) {
      setError('The new passphrases do not match.');
      return;
    }
    setBusy(true);
    let submitted = false;
    try {
      const { changePassphrase } = await import('../lib/crypto');
      const profile = await changePassphrase(state.profile, current, next);
      vaultMemory.assert(vaultKey, epoch);
      submitted = true;
      await repository.updateProfile(profile, state.vaultRevision);
      vaultMemory.assert(vaultKey, epoch);
      vaultMemory.lock();
    } catch (cause) {
      if (vaultMemory.get().epoch !== epoch) return;
      setUncertain(submitted);
      setError(
        submitted
          ? 'Unable to confirm the change. Lock and reload, then try the new passphrase first. If it fails, try the previous passphrase.'
          : cause instanceof Error
            ? cause.message
            : 'Unable to change the passphrase.',
      );
    } finally {
      form.current?.reset();
      setValid(false);
      setBusy(false);
    }
  }
  return (
    <section className="settings-section">
      <h2>Master passphrase</h2>
      <p className="muted">
        Use a new passphrase of at least 16 characters. Changing it locks every open vault tab. Your
        recovery key stays the same. Existing backups keep their original passphrase; download a new
        backup afterward.
      </p>
      <form
        ref={form}
        onInput={() => {
          if (form.current) {
            const fields = new FormData(form.current),
              current = String(fields.get('current') ?? ''),
              next = String(fields.get('next') ?? ''),
              confirm = String(fields.get('confirm') ?? '');
            setValid(
              Boolean(current) &&
                next.length >= 16 &&
                next.length <= 1024 &&
                next !== current &&
                next === confirm,
            );
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          Current master passphrase
          <input
            name="current"
            type="password"
            autoComplete="current-password"
            required
            disabled={busy || uncertain}
          />
        </label>
        <label>
          New master passphrase
          <input
            name="next"
            type="password"
            autoComplete="new-password"
            required
            minLength={16}
            maxLength={1024}
            disabled={busy || uncertain}
          />
        </label>
        <label>
          Confirm new master passphrase
          <input
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            minLength={16}
            maxLength={1024}
            disabled={busy || uncertain}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {uncertain ? (
          <Button type="button" variant="outline" onClick={() => vaultMemory.lock()}>
            Lock and reload vault
          </Button>
        ) : (
          <Button disabled={busy || !valid}>
            {busy ? 'Changing securely…' : 'Change master passphrase'}
          </Button>
        )}
      </form>
    </section>
  );
}
