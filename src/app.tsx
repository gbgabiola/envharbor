import { lazy, Suspense } from 'react';
import { ThemeProvider } from './components/theme-provider';
import { AuthGate } from './components/auth-gate';
const VaultApplication = lazy(() =>
  import('./components/vault-application').then((module) => ({ default: module.VaultApplication })),
);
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
