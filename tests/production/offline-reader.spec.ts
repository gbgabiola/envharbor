import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { createBackup } from '../../src/lib/backup';
import { fixture, passphrase } from './vault-fixture';
test('opens the standalone reader without network access using either vault credential', async ({
  page,
  context,
}) => {
  const { created, state } = await fixture(page);
  const backup = JSON.stringify(await createBackup(state, created.key));
  const requests: string[] = [];
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await page.goto(pathToFileURL(process.cwd() + '/dist/offline-reader.html').href);
  for (const recovery of [false, true]) {
    await page.getByLabel('Encrypted backup', { exact: true }).setInputFiles({
      name: 'caffeinawa.envharbor',
      mimeType: 'application/json',
      buffer: Buffer.from(backup),
    });
    await page.getByLabel('Use a recovery key instead of a passphrase').setChecked(recovery);
    await page
      .getByLabel('Passphrase or recovery key', { exact: true })
      .fill(recovery ? created.recoveryKey : passphrase);
    await page.getByRole('button', { name: 'Unlock backup', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your backed-up variables' })).toBeVisible();
    await page.getByRole('button', { name: 'Reveal DATABASE_URL', exact: true }).first().click();
    await expect(page.getByText(/caffeinawa_dev:example_only/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Lock reader', exact: true }).click();
    await expect(page.getByText(/caffeinawa_dev:example_only/)).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});
