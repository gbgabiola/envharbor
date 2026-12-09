import { test, expect } from '@playwright/test';
import { fixture, unlock, passphrase } from './vault-fixture';
test('preserves an interrupted variable draft and requires explicit reload before another save', async ({
  page,
}) => {
  const { faults, operations } = await fixture(page);
  await unlock(page);
  await page.getByRole('button', { name: 'Edit DATABASE_URL', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit variable', exact: true });
  await dialog
    .getByLabel('Value', { exact: true })
    .fill('postgresql://caffeinawa_preview:example_only@preview.caffeinawa.invalid/storefront');
  faults.write = true;
  await dialog.getByRole('button', { name: 'Save variable', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Unable to confirm');
  await expect(dialog.getByLabel('Value', { exact: true })).toHaveValue(/caffeinawa_preview/);
  await expect(dialog.getByRole('button', { name: 'Save variable', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(dialog.getByLabel('Value', { exact: true })).toHaveValue(/caffeinawa_preview/);
  expect(operations).toHaveLength(1);
  expect(JSON.stringify(operations)).not.toContain('caffeinawa_preview');
  faults.read = true;
  await dialog.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await page.getByRole('button', { name: 'Discard draft and reload', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Your draft is still available');
  await expect(dialog.getByLabel('Value', { exact: true })).toHaveValue(/caffeinawa_preview/);
  faults.read = false;
  faults.write = false;
  await dialog.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await page.getByRole('button', { name: 'Discard draft and reload', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});
test('does not repeat a committed save after its refresh fails', async ({ page }) => {
  const { faults, operations } = await fixture(page);
  await unlock(page);
  await page.getByRole('button', { name: 'Edit DATABASE_URL', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit variable', exact: true });
  await dialog.getByLabel('Note', { exact: false }).fill('Use the preview ordering database.');
  faults.read = true;
  await dialog.getByRole('button', { name: 'Save variable', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Saved, but');
  await expect(dialog.getByLabel('Note', { exact: false })).toHaveValue(
    'Use the preview ordering database.',
  );
  await expect(dialog.getByRole('button', { name: 'Save variable', exact: true })).toBeDisabled();
  expect(operations).toHaveLength(1);
  faults.read = false;
  await dialog.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await page.getByRole('button', { name: 'Discard draft and reload', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Use the preview ordering database.', { exact: true })).toBeVisible();
});
test('recovers a lost save acknowledgement by loading the committed version', async ({ page }) => {
  const { faults, operations } = await fixture(page);
  await unlock(page);
  await page.getByRole('button', { name: 'Edit CHECKOUT_API_URL', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit variable', exact: true });
  await dialog
    .getByLabel('Value', { exact: true })
    .fill('https://preview-checkout.caffeinawa.invalid/v2');
  faults.lostReply = true;
  await dialog.getByRole('button', { name: 'Save variable', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Unable to confirm');
  faults.lostReply = false;
  await dialog.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await page.getByRole('button', { name: 'Discard draft and reload', exact: true }).click();
  await page.getByRole('button', { name: 'Reveal CHECKOUT_API_URL', exact: true }).click();
  await expect(
    page.getByText('https://preview-checkout.caffeinawa.invalid/v2', { exact: true }),
  ).toBeVisible();
  expect(operations).toHaveLength(1);
});
test('clears revealed values and an active draft when the owner session expires', async ({
  page,
}) => {
  const { faults } = await fixture(page);
  await unlock(page);
  await page.getByRole('button', { name: 'Reveal DATABASE_URL', exact: true }).click();
  await page.getByRole('button', { name: 'Edit DATABASE_URL', exact: true }).click();
  await page
    .getByLabel('Value', { exact: true })
    .fill('postgresql://private-draft.caffeinawa.invalid/storefront');
  faults.expired = true;
  await page.getByRole('button', { name: 'Save variable', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Continue with GitHub', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Value', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/private-draft/)).toHaveCount(0);
});
test('changes a passphrase without sending it to the server and locks every open tab', async ({
  page,
  context,
}) => {
  const { created, state, operations } = await fixture(page);
  await unlock(page, '/settings');
  const second = await context.newPage();
  await unlock(second);
  const next = 'Caffeinawa renewed operations passphrase';
  await page.getByLabel('Current master passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('New master passphrase', { exact: true }).fill(next);
  await page.getByLabel('Confirm new master passphrase', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Change master passphrase', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
  await expect(second.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
  expect(operations).toHaveLength(1);
  expect(JSON.stringify(operations)).not.toContain(next);
  expect(JSON.stringify(operations)).not.toContain(passphrase);
  expect(state.profile!.recovery).toEqual(created.profile.recovery);
  await page.getByLabel('Master passphrase', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});
test('locks on pagehide and stays locked after a persisted pageshow event', async ({ page }) => {
  await fixture(page);
  await unlock(page);
  await page.getByRole('button', { name: 'Reveal DATABASE_URL', exact: true }).click();
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
  await expect(page.getByText(/caffeinawa_dev:example_only/)).toHaveCount(0);
});
