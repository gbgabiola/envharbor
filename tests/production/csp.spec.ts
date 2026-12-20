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
  let vaultRequested!: () => void;
  const vaultRequest = new Promise<void>((resolve) => {
    vaultRequested = resolve;
  });
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/session') events.push('session-request');
    if (path.startsWith('/assets/vault-application-')) events.push('application-request');
    if (path.startsWith('/assets/console-')) events.push('console-request');
    if (path === '/api/vault') {
      events.push('vault-request');
      vaultRequested();
    }
  });
  page.on('response', (response) => {
    if (response.url().includes('/assets/vault-application-')) events.push('application-response');
  });
  // Hold the application chunk until the vault is requested: loading the data must not wait for it.
  await page.route('**/assets/vault-application-*', async (route) => {
    await vaultRequest;
    await route.continue();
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
  expect(events.indexOf('application-request')).toBeLessThan(events.indexOf('session-request'));
  expect(page.url()).toContain('/settings');
  // The console is fetched while the unlock screen is shown, not after unlocking.
  await expect.poll(() => events.includes('console-request')).toBe(true);
  await page
    .getByLabel('Master passphrase', { exact: true })
    .fill('synthetic production passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('restores a valid workspace across a full reload and returns deleted selections to the library', async ({
  page,
}) => {
  const created = await createVault('synthetic workspace passphrase');
  const project = crypto.randomUUID(),
    service = crypto.randomUUID();
  const state = {
    ...emptyState(),
    profile: created.profile,
    projects: [{ id: project, vault_id: created.profile.id, name: 'Synthetic project' }],
    services: [{ id: service, project_id: project, name: 'API' }],
    environments: [],
  };
  await page.route('**/api/session', (route) =>
    route.fulfill({
      json: { userId: 'synthetic-owner', owner: true, enrolled: true, verified: true },
    }),
  );
  await page.route('**/api/vault', (route) => route.fulfill({ json: state }));
  await page.goto('/');
  await page
    .getByLabel('Master passphrase', { exact: true })
    .fill('synthetic workspace passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Project Library', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open Synthetic project', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic project', exact: true })).toBeVisible();
  await page.reload();
  await page
    .getByLabel('Master passphrase', { exact: true })
    .fill('synthetic workspace passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic project', exact: true })).toBeVisible();
  state.projects = [];
  state.services = [];
  await page.reload();
  await page
    .getByLabel('Master passphrase', { exact: true })
    .fill('synthetic workspace passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Project Library', exact: true })).toBeVisible();
  await expect(
    page.getByText('Every project starts with a safe place.', { exact: true }),
  ).toBeVisible();
});
