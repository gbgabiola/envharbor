import { test, expect } from '@playwright/test';
import { fixture } from './vault-fixture';
declare global {
  interface Window {
    firstContentTheme?: string;
  }
}
for (const [stored, expected] of [
  [null, 'dark'],
  ['dark', 'dark'],
  ['light', 'light'],
] as const)
  test(`renders the first content in the ${expected} theme when ${stored ? 'the saved theme is ' + stored : 'the system prefers dark'}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await fixture(page);
    await page.addInitScript((value) => {
      if (value) localStorage.setItem('envharbor-theme', value);
      new MutationObserver((_, observer) => {
        const root = document.getElementById('root');
        if (!root?.childElementCount) return;
        window.firstContentTheme = document.documentElement.classList.contains('dark')
          ? 'dark'
          : 'light';
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    }, stored);
    await page.goto('/');
    await page.getByLabel('Master passphrase', { exact: true }).waitFor();
    expect(await page.evaluate(() => window.firstContentTheme)).toBe(expected);
  });
