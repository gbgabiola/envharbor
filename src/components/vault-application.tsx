import { lazy, Suspense, useCallback, useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { LockKeyhole } from 'lucide-react';

import { VaultAccess } from './vault-access';
const loadConsole = () => import('./console');
const Console = lazy(() => loadConsole().then((module) => ({ default: module.Console })));
// Fetch the console and key derivation code while the passphrase is typed.
function preloadUnlockedViews() {
  void Promise.all([loadConsole(), import('../lib/crypto')]).catch(() => {});
}
import { Button } from './ui/button';
import { useAutoLock } from '../hooks/use-auto-lock';
import { useVaultMemory, vaultMemory } from '../lib/vault-memory';
import { repository } from '../lib/repository';
function VaultContent() {
  useAutoLock();
  const { epoch } = useVaultMemory();
  const queryClient = useQueryClient();
  useEffect(() => {
    let previous = vaultMemory.get().epoch;
    return vaultMemory.subscribe(() => {
      if (vaultMemory.get().epoch !== previous) {
        previous = vaultMemory.get().epoch;
        void queryClient.cancelQueries();
        queryClient.clear();
      }
    });
  }, [queryClient]);
  return <VaultSession key={epoch} epoch={epoch} />;
}
function VaultSession({ epoch }: { epoch: number }) {
  const { key } = useVaultMemory();
  const query = useQuery({ queryKey: ['vault', epoch], queryFn: () => repository.load() });
  const refetch = query.refetch;
  const reload = useCallback(async () => {
    const result = await refetch();
    if (result.error) throw result.error;
  }, [refetch]);
  const unlocking = !!query.data && (!key || !query.data.profile);
  useEffect(() => {
    if (unlocking) preloadUnlockedViews();
  }, [unlocking]);
  if (query.isPending) return <VaultAccess state={null} reload={reload} epoch={epoch} />;
  if (!query.data)
    return (
      <div className="loading-page">
        <LockKeyhole size={30} />
        <h1>Your vault is temporarily unavailable.</h1>
        <p className="muted">
          Your data remains encrypted. Check your connection or use a downloaded backup.
        </p>
        <Button onClick={() => void query.refetch()}>Retry connection</Button>
        <a href="/offline-reader.html">Open offline backup reader</a>
      </div>
    );
  if (!key || !query.data.profile)
    return <VaultAccess state={query.data} reload={reload} epoch={epoch} />;
  return (
    <Suspense
      fallback={
        <div className="loading-page" role="status">
          Opening console…
        </div>
      }
    >
      <Console state={query.data} vaultKey={key} epoch={epoch} reload={reload} />
    </Suspense>
  );
}
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
export function VaultApplication() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <VaultContent />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
