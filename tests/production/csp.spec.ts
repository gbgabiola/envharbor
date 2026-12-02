import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createVault } from '../../src/lib/crypto';
import { emptyState } from '../../src/lib/models';
test('loads and unlocks the production bundle without eval under the deployed CSP', async ({
  page,
}) => {
  const created = await createVault('synthetic production passphrase');
  const state = { ...emptyState(), profile: created.profile };
  const csp = readFileSync('public/_headers', 'utf8').match(/Content-Security-Policy: (.+)/)![1];
  const violations: string[] = [],
    errors: string[] = [],
    events: string[] = [];
  await page.exposeFunction('recordViolation', (directive: string) => violations.push(directive));
  await page.addInitScript(() => {
    window.addEventListener('securitypolicyviolation', (event) => {
      void (
        window as unknown as { recordViolation: (directive: string) => Promise<void> }
      ).recordViolation(event.violatedDirective);
    });
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/vault') events.push('vault-request');
  });
  page.on('response', (response) => {
    if (response.url().includes('/assets/vault-application-')) events.push('application-response');
  });
  await page.route('**/api/session', (route) =>
    route.fulfill({
      json: { userId: 'synthetic-owner', owner: true, enrolled: true, verified: true },
    }),
  );
  let releaseSnapshot!: () => void;
  const snapshotReady = new Promise<void>((resolve) => {
    releaseSnapshot = resolve;
  });
  await page.route('**/api/vault', async (route) => {
    await snapshotReady;
    await route.fulfill({ json: state });
  });
  await page.route('**/settings', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy': csp,
        'cache-control': 'no-store',
      },
    });
  });
  await page.goto('/settings');
  const heading = await page
    .getByRole('heading', { name: 'Welcome to your harbor.' })
    .elementHandle();
  await expect(page.getByLabel('Master passphrase', { exact: true })).toBeDisabled();
  releaseSnapshot();
  await expect(page.getByLabel('Master passphrase', { exact: true })).toBeEnabled();
  expect(await heading!.evaluate((element) => element.isConnected)).toBe(true);
  expect(events.indexOf('vault-request')).toBeGreaterThanOrEqual(0);
  expect(events.indexOf('vault-request')).toBeLessThan(events.indexOf('application-response'));
  expect(page.url()).toContain('/settings');
  await page
    .getByLabel('Master passphrase', { exact: true })
    .fill('synthetic production passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});
