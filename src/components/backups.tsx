import { getPreference, setPreference } from '../lib/preference';
import { useRef, useState } from 'react';
import { Archive, Download, Upload } from 'lucide-react';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { vaultMemory } from '../lib/vault-memory';
import { repository } from '../lib/repository';
import { snapshotFingerprint } from '../lib/workspace';
import { writeVariableSort } from '../lib/ordering';
import { createBackup, prepareRestore, readBackup } from '../lib/backup';
import { downloadFile, fileText } from '../lib/utils';
import type { VaultState } from '../lib/models';
export function Backups({
  state,
  vaultKey,
  epoch,
  reload,
  notify,
}: {
  state: VaultState;
  vaultKey: CryptoKey;
  epoch: number;
  reload: () => Promise<void>;
  notify: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [lastBackup, setLastBackup] = useState(() =>
    getPreference('envharbor-backup-' + state.profile!.id),
  );
  const [restoreText, setRestoreText] = useState('');
  const [credential, setCredential] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [error, setError] = useState('');
  const credentialInput = useRef<HTMLInputElement>(null);
  const refocusCredential = useRef(false);
  async function backup() {
    setBusy(true);
    setError('');
    try {
      const latest = await repository.load();
      vaultMemory.assert(vaultKey, epoch);
      const data = await createBackup(latest, vaultKey);
      const fingerprint = await snapshotFingerprint(latest);
      vaultMemory.assert(vaultKey, epoch);
      downloadFile(
        'envharbor-' + new Date().toISOString().slice(0, 10) + '.envharbor',
        JSON.stringify(data),
      );
      const now = new Date().toISOString();
      setPreference('envharbor-backup-' + state.profile!.id, now);
      setPreference('envharbor-backup-fingerprint:' + state.profile!.id, fingerprint);
      setLastBackup(now);
      notify('Encrypted backup prepared. Verify it was saved.');
    } catch {
      setError('Unable to prepare backup. Retry when the connection is available.');
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    setBusy(true);
    setError('');
    try {
      const bundle = await readBackup(restoreText, credential, recovery);
      setCredential('');
      const prepared = await prepareRestore(bundle, state.profile!, vaultKey);
      vaultMemory.assert(vaultKey, epoch);
      await repository.restore(state.profile!.id, prepared);
      vaultMemory.assert(vaultKey, epoch);
      for (const environment of prepared.environments) writeVariableSort(environment.id, 'custom');
      setRestoreText('');
      setConfirmRestore(false);
      await reload();
      notify('Backup restored securely.');
    } catch {
      setCredential('');
      // Close the confirmation so the error is visible and the credential can be entered again.
      refocusCredential.current = true;
      setConfirmRestore(false);
      setError(
        'Restore failed. Check the credential, backup integrity, and that the destination vault is empty. Nothing was partially imported.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">KEEP A WAY BACK IN</span>
          <h1>Backups & recovery</h1>
          <p className="muted">An independent copy, encrypted and ready when you need it.</p>
        </div>
      </div>
      <section className="backup-card">
        <div className="backup-illustration">
          <Archive size={34} />
        </div>
        <div>
          <h2>Your safety net.</h2>
          <p className="muted">
            Download a complete encrypted copy of your vault. Store it outside this app and test it
            with the offline reader.
          </p>
          <p className="backup-date">
            Last prepared on this device:{' '}
            {lastBackup ? new Date(lastBackup).toLocaleString() : 'No backup recorded'}
          </p>
          <p className="muted small">
            Create a fresh backup after making changes. Confirm the file was saved successfully.
          </p>
          <Button disabled={busy} onClick={() => void backup()}>
            <Download size={16} />
            {busy ? 'Working…' : 'Download encrypted backup'}
          </Button>
        </div>
      </section>
      <section className="settings-section">
        <h2>Read a backup offline</h2>
        <p className="muted">
          Download the standalone reader with your backup. It works without the backend or network
          access using your passphrase or recovery key.
        </p>
        <div className="heading-actions">
          <Button asChild variant="outline">
            <a href="/offline-reader.html" download>
              <Download size={16} />
              Download offline reader
            </a>
          </Button>
          <a href="/offline-reader.html" className="text-link">
            Open reader
          </a>
        </div>
      </section>
      <section className="settings-section">
        <h2>Restore an encrypted backup</h2>
        <p className="muted">
          Restore is available only in an empty vault. Imported secrets are encrypted again with
          this vault’s key.
        </p>
        {state.projects.length ? (
          <div className="notice">
            This vault has projects. Restore into a new, empty vault to avoid overwriting existing
            data.
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setConfirmRestore(true);
            }}
          >
            <label>
              Encrypted backup file
              <input
                type="file"
                accept=".envharbor,application/json"
                onChange={(event) => {
                  setRestoreText('');
                  setError('');
                  const file = event.target.files?.[0];
                  if (file)
                    void fileText(file)
                      .then(setRestoreText)
                      .catch(() => setError('Unable to read this backup file.'));
                }}
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={recovery}
                onChange={(e) => {
                  setRecovery(e.target.checked);
                  setCredential('');
                }}
              />
              Use the backup’s recovery key
            </label>
            <label>
              {recovery ? 'Backup recovery key' : 'Backup master passphrase'}
              <input
                ref={credentialInput}
                type="password"
                autoComplete="off"
                required
                value={credential}
                onChange={(e) => setCredential(e.target.value)}
              />
            </label>
            <Button disabled={!restoreText || !credential || busy}>
              <Upload size={16} />
              Review restore
            </Button>
          </form>
        )}
      </section>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Dialog
        title="Restore into this empty vault?"
        description="The entire file will be validated before any data is written. Your current vault passphrase and recovery key will continue to apply."
        open={confirmRestore}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirmRestore(false);
        }}
        closeDisabled={busy}
        onCloseAutoFocus={(event) => {
          if (!refocusCredential.current) return;
          refocusCredential.current = false;
          event.preventDefault();
          credentialInput.current?.focus();
        }}
      >
        <div className="dialog-actions">
          <Button variant="outline" disabled={busy} onClick={() => setConfirmRestore(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void restore()}>
            {busy ? 'Restoring…' : 'Restore backup'}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
