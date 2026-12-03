import { useEffect, useState } from 'react';
import { Archive } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { VaultState } from '../lib/models';
import { getPreference } from '../lib/preference';
import { snapshotFingerprint } from '../lib/workspace';
import { Button } from './ui/button';
export function BackupReminder({ state }: { state: VaultState }) {
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    let active = true;
    if (!state.profile || !state.projects.length) {
      setNeeded(false);
      return;
    }
    void snapshotFingerprint(state)
      .then((fingerprint) => {
        if (active)
          setNeeded(
            getPreference('envharbor-backup-fingerprint:' + state.profile!.id) !== fingerprint,
          );
      })
      .catch(() => {
        if (active) setNeeded(true);
      });
    return () => {
      active = false;
    };
  }, [state]);
  if (!needed) return null;
  return (
    <aside className="workspace-backup-reminder" aria-label="Backup reminder">
      <Archive size={19} />
      <div>
        <strong>Keep your backup current</strong>
        <p>No matching backup of these projects and variables is recorded in this browser.</p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to="/backups">Back up now</Link>
      </Button>
    </aside>
  );
}
