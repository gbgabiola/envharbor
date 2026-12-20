import React from 'react';
import ReactDOM from 'react-dom/client';

import { App } from './app';
import { applyInitialTheme } from './components/theme-provider';

import './styles.css';
applyInitialTheme();
async function start() {
  if (import.meta.env.VITE_DEMO_MODE === 'true')
    await import('./lib/demo').then((module) => module.seedDemo());
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
void start().catch(() => {
  document.getElementById('root')!.textContent = 'Unable to start EnvHarbor. Reload to retry.';
});
