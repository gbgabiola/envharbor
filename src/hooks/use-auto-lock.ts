import { useEffect } from 'react';
import { connectLockChannel, vaultMemory } from '../lib/vault-memory';
export const IDLE_MS = 5 * 60 * 1000;
export function useAutoLock() {
  useEffect(() => {
    let lastActivity = Date.now();
    const check = () => {
      if (Date.now() - lastActivity >= IDLE_MS) {
        vaultMemory.lock();
        lastActivity = Date.now();
      }
    };
    const activity = () => {
      // An expired deadline must lock before a late input can extend it.
      check();
      lastActivity = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((event) => window.addEventListener(event, activity, { passive: true }));
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 1000);
    const disconnect = connectLockChannel();
    const unload = () => vaultMemory.lock(false);
    window.addEventListener('pagehide', unload);
    return () => {
      clearInterval(timer);
      disconnect();
      events.forEach((event) => window.removeEventListener(event, activity));
      window.removeEventListener('focus', check);
      window.removeEventListener('pagehide', unload);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
}
