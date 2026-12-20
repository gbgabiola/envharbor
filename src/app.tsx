import { lazy, Suspense } from 'react';
import { ThemeProvider } from './components/theme-provider';
import { AuthGate } from './components/auth-gate';
const loadVaultApplication = () => import('./components/vault-application');
const VaultApplication = lazy(() =>
  loadVaultApplication().then((module) => ({ default: module.VaultApplication })),
);
// Download the vault application while the session is checked instead of after it.
// A failed prefetch is retried when the lazy component renders.
void loadVaultApplication().catch(() => {});
export function App() {
  return (
    <ThemeProvider>
      <AuthGate>
        <Suspense
          fallback={
            <div className="loading-page" role="status">
              Opening your harbor…
            </div>
          }
        >
          <VaultApplication />
        </Suspense>
      </AuthGate>
    </ThemeProvider>
  );
}
