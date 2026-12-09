import { expect, type Page } from '@playwright/test';
import { createVault, encryptVariables } from '../../src/lib/crypto';
import { emptyState, type VaultState } from '../../src/lib/models';
export const passphrase = 'Caffeinawa local operations passphrase';
export async function fixture(page: Page) {
  const created = await createVault(passphrase),
    project = crypto.randomUUID(),
    service = crypto.randomUUID();
  const state: VaultState = {
    ...emptyState(),
    profile: created.profile,
    projects: [{ id: project, vault_id: created.profile.id, name: 'Caffeinawa' }],
    services: [
      { id: service, project_id: project, name: 'Storefront' },
      { id: crypto.randomUUID(), project_id: project, name: 'Ordering API' },
    ],
    environments: [],
  };
  const rows = [
    {
      id: crypto.randomUUID(),
      key: 'DATABASE_URL',
      value: 'postgresql://caffeinawa_dev:example_only@db.caffeinawa.invalid:5432/storefront',
      note: 'Local ordering database; sample credentials only.',
    },
    {
      id: crypto.randomUUID(),
      key: 'CHECKOUT_API_URL',
      value: 'https://checkout.caffeinawa.invalid/v1',
      note: '',
    },
  ];
  for (const name of ['Development', 'Production']) {
    const id = crypto.randomUUID();
    state.environments.push({
      id,
      service_id: service,
      name,
      revision: 0,
      updated_at: new Date().toISOString(),
      payload: await encryptVariables(created.key, created.profile.id, id, rows),
    });
  }
  const faults = { read: false, write: false, lostReply: false, expired: false };
  const operations: Record<string, unknown>[] = [];
  await page.context().route('**/api/session', (route) =>
    route.fulfill({
      json: faults.expired
        ? null
        : { userId: 'caffeinawa-owner', owner: true, enrolled: true, verified: true },
    }),
  );
  await page.context().route('**/api/vault', async (route) => {
    if (faults.expired) return route.fulfill({ status: 401, json: { error: 'Sign in again.' } });
    if (route.request().method() === 'GET')
      return route.fulfill({
        status: faults.read ? 503 : 200,
        json: faults.read ? { error: 'Temporarily unavailable' } : state,
      });
    const op = route.request().postDataJSON();
    operations.push(op);
    if (faults.write) return route.abort('failed');
    if (op.action === 'save') {
      const row = state.environments.find((row) => row.id === op.id)!;
      if (row.revision !== op.revision)
        return route.fulfill({ status: 409, json: { error: 'Conflict' } });
      row.payload = op.payload;
      row.revision++;
      row.updated_at = new Date().toISOString();
    } else if (op.action === 'profile') {
      if (op.revision !== state.vaultRevision)
        return route.fulfill({ status: 409, json: { error: 'Conflict' } });
      state.profile = op.profile;
      state.vaultRevision++;
    } else throw new Error('Unexpected fixture mutation');
    if (faults.lostReply) return route.abort('failed');
    return route.fulfill({ json: null });
  });
  return { created, state, rows, faults, operations };
}
export async function unlock(page: Page, path = '/') {
  await page.goto(path);
  await page.getByLabel('Master passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  if (path === '/') {
    await expect(
      page.getByRole('heading', { name: /^(Project Library|Environment variables)$/ }),
    ).toBeVisible();
    if (await page.getByRole('button', { name: 'Open Caffeinawa', exact: true }).isVisible())
      await page.getByRole('button', { name: 'Open Caffeinawa', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Environment variables', exact: true }),
    ).toBeVisible();
  } else await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
}
