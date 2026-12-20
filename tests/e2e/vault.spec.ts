import { test, expect, type Page } from '@playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readBackup } from '../../src/lib/backup';
async function unlock(page: Page) {
  await page.goto('/');
  await page.getByLabel('Master passphrase', { exact: true }).fill('envharbor demo passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Project Library', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open Caffeinawa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Environment variables' })).toBeVisible();
}
test('edits, searches, imports and explicitly exports variables', async ({ page }) => {
  await unlock(page);
  await expect(page.getByText('demo-only-not-a-real-secret', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reveal API_KEY', exact: true }).click();
  await expect(page.getByText('demo-only-not-a-real-secret', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add variable', exact: true }).click();
  await page.getByLabel('Variable name', { exact: true }).fill('NEW_TOKEN');
  await page.getByLabel('Value', { exact: true }).fill('synthetic-added-secret');
  await page.getByRole('button', { name: 'Save variable', exact: true }).click();
  await expect(page.getByText('NEW_TOKEN', { exact: true })).toBeVisible();
  await page.getByLabel('Search variable names').fill('NEW_TOKEN');
  await expect(page.getByText('API_KEY', { exact: true })).toHaveCount(0);
  await page.getByLabel('Search variable names').clear();
  await page.getByRole('button', { name: 'Import .env', exact: true }).click();
  await page.getByLabel('.env file').setInputFiles({
    name: '.env',
    mimeType: 'text/plain',
    buffer: Buffer.from('NEW_TOKEN=replaced\nIMPORTED=yes'),
  });
  await expect(page.getByText('Keep existing', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Import variables', exact: true }).click();
  await expect(page.getByText('IMPORTED', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Export plaintext variables?' })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download plaintext .env' }).click();
  const file = await downloaded;
  const contents = await readFile((await file.path())!, 'utf8');
  expect(contents).toContain('NEW_TOKEN="synthetic-added-secret"');
  expect(contents).toContain('IMPORTED="yes"');
});
test('locks all tabs and clears an open editor', async ({ page, context }) => {
  await unlock(page);
  const second = await context.newPage();
  await unlock(second);
  await page.getByRole('button', { name: 'Edit API_KEY', exact: true }).click();
  await expect(page.getByLabel('Value', { exact: true })).toHaveValue(
    'demo-only-not-a-real-secret',
  );
  await second.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
  await expect(page.getByLabel('Value', { exact: true })).toHaveCount(0);
  await expect(second.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});
test('locks after the idle deadline including a suspended tab', async ({ page }) => {
  await unlock(page);
  await page.clock.install();
  await page.clock.fastForward(301_000);
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});
test('locks on reload and does not persist plaintext', async ({ page }) => {
  await unlock(page);
  const stored = await page.evaluate(() =>
    JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }),
  );
  expect(stored).not.toContain('demo-only-not-a-real-secret');
  expect(stored).not.toContain('DATABASE_URL');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});
test('downloads and reads an encrypted backup without network access', async ({
  page,
  context,
}) => {
  await unlock(page);
  await page.getByRole('link', { name: 'Backups & recovery', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download encrypted backup', exact: true }).click();
  const backup = await download,
    backupPath = (await backup.path())!;
  expect(await readFile(backupPath, 'utf8')).not.toContain('demo-only-not-a-real-secret');
  const reader = await context.newPage();
  const requests: string[] = [];
  reader.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await reader.goto(pathToFileURL(process.cwd() + '/dist/offline-reader.html').href);
  await reader.getByLabel('Encrypted backup', { exact: true }).setInputFiles(backupPath);
  await reader
    .getByLabel('Passphrase or recovery key', { exact: true })
    .fill('envharbor demo passphrase');
  await reader.getByRole('button', { name: 'Unlock backup', exact: true }).click();
  await expect(reader.getByRole('heading', { name: 'Your backed-up variables' })).toBeVisible();
  await reader.getByRole('button', { name: 'Reveal API_KEY', exact: true }).first().click();
  await expect(reader.getByText('demo-only-not-a-real-secret', { exact: true })).toBeVisible();
  expect(requests).toEqual([]);
  await reader.getByRole('button', { name: 'Lock reader', exact: true }).click();
  await expect(reader.getByText('demo-only-not-a-real-secret', { exact: true })).toHaveCount(0);
});
test('renders a usable desktop and mobile console', async ({ page }) => {
  await unlock(page);
  await mkdir('.local', { recursive: true });
  await page.screenshot({ path: '.local/desktop.png', fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '.local/mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
  await page.getByRole('dialog').getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});
test('reflows narrow and tablet layouts and supports keyboard navigation', async ({ page }) => {
  await unlock(page);
  for (const width of [320, 820]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const tabTops = await page
      .getByRole('tab')
      .evaluateAll((tabs) => new Set(tabs.map((tab) => tab.getBoundingClientRect().top)).size);
    expect(tabTops).toBe(1);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const mismatchedTooltips = await page.locator('button[aria-label]').evaluateAll((buttons) =>
    buttons
      .filter((button) => !button.textContent?.trim())
      .filter((button) => button.getAttribute('title') !== button.getAttribute('aria-label'))
      .map((button) => button.getAttribute('aria-label')),
  );
  expect(mismatchedTooltips).toEqual([]);
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
  });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
  const development = page.getByRole('tab', { name: 'Development', exact: true });
  await development.focus();
  await page.keyboard.press('ArrowRight');
  const staging = page.getByRole('tab', { name: 'Staging', exact: true });
  await expect(staging).toBeFocused();
  await expect(staging).toHaveAttribute('aria-selected', 'true');
  await expect(development).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('Home');
  await expect(development).toBeFocused();
  const actions = page.getByRole('button', { name: 'Environment actions' });
  await actions.click();
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Rename environment' })).toBeHidden();
  await expect(actions).toBeFocused();
  await actions.click();
  await page.getByRole('heading', { name: 'Environment variables' }).click();
  await expect(page.getByRole('button', { name: 'Rename environment' })).toBeHidden();
});

test('compares environments without exposing values and closes across tabs when locked', async ({
  page,
  context,
}) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Compare environments', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Compare environments' });
  await expect(
    dialog.getByText('Both environments have the same variable names, values, and notes.'),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('tab', { name: 'Production', exact: true }).click();
  await page.getByRole('button', { name: 'Edit API_KEY', exact: true }).click();
  await page.getByLabel('Value', { exact: true }).fill('synthetic-production-comparison');
  await page.getByRole('button', { name: 'Save variable', exact: true }).click();
  await page.getByRole('button', { name: 'Compare environments', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Compare environments' });
  await expect(dialog.getByText('Different value', { exact: true })).toBeVisible();
  await expect(dialog.getByText('synthetic-production-comparison', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('demo-only-not-a-real-secret', { exact: true })).toHaveCount(0);
  await dialog.getByLabel('First environment').selectOption({ label: 'Development' });
  await expect(dialog.getByText('Choose two different environments.')).toBeVisible();
  await dialog.getByLabel('Second environment').selectOption({ label: 'Production' });
  await expect(dialog.getByText('Different value', { exact: true })).toBeVisible();
  await dialog.getByLabel('Search compared variable names').fill('API_KEY');
  await expect(dialog.getByText('API_KEY', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await mkdir('.local', { recursive: true });
  await page.screenshot({ path: '.local/comparison-mobile.png', fullPage: true });
  const second = await context.newPage();
  await unlock(second);
  await second.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});

test('edits compared destinations independently and reviews transfers on mobile', async ({
  page,
  context,
}) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Compare environments', exact: true }).click();
  const comparison = page.getByRole('dialog', { name: 'Compare environments', exact: true });
  await comparison.getByLabel('Show differences only').uncheck();
  await comparison.getByLabel('Second environment').selectOption({ label: 'Production' });
  await comparison
    .getByRole('button', { name: 'Reveal API_KEY in Development', exact: true })
    .click();
  await expect(comparison.getByText('demo-only-not-a-real-secret', { exact: true })).toHaveCount(1);
  await comparison.getByRole('button', { name: 'Edit API_KEY in Production', exact: true }).click();
  let editor = page.getByRole('dialog', { name: 'Edit API_KEY in Production', exact: true });
  await editor.getByLabel('Value', { exact: true }).fill('synthetic-compared-production');
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(editor.getByLabel('Value', { exact: true })).toHaveValue(
    'synthetic-compared-production',
  );
  await editor.getByRole('button', { name: 'Save to Production', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(comparison.getByText('Saved API_KEY in Production.', { exact: true })).toBeVisible();
  await comparison
    .getByRole('button', { name: 'Reveal API_KEY in Production', exact: true })
    .click();
  await expect(
    comparison.getByText('synthetic-compared-production', { exact: true }),
  ).toBeVisible();
  await comparison
    .getByRole('button', { name: 'Reveal API_KEY in Development', exact: true })
    .click();
  await expect(comparison.getByText('demo-only-not-a-real-secret', { exact: true })).toBeVisible();
  await page.screenshot({ path: '.local/comparison-editor-desktop.png', fullPage: true });
  await comparison
    .getByRole('button', { name: 'Use in Production: copy API_KEY from Development', exact: true })
    .click();
  editor = page.getByRole('dialog', { name: 'Edit API_KEY in Production', exact: true });
  await expect(editor.getByLabel('Value', { exact: true })).toHaveValue(
    'demo-only-not-a-real-secret',
  );
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '.local/comparison-edit-mobile.png', fullPage: true });
  await editor.getByRole('button', { name: 'Review copy to Production', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Copy API_KEY to Production?', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm copy to Production', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(comparison.getByText('Same value and note', { exact: true })).toHaveCount(3);
  await page.screenshot({ path: '.local/comparison-editor-mobile.png', fullPage: true });
  await comparison.getByRole('button', { name: 'Edit API_KEY in Production', exact: true }).click();
  await page.getByLabel('Value', { exact: true }).fill('synthetic-unsaved-draft');
  const second = await context.newPage();
  await unlock(second);
  await second.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Value', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});

test('disables unchanged and reverted edits, renames, comparisons, and imports', async ({
  page,
}) => {
  await unlock(page);
  const edit = page.getByRole('button', { name: 'Edit API_KEY', exact: true });
  await expect(edit).toHaveAttribute('title', 'Edit API_KEY');
  await edit.click();
  const save = page.getByRole('button', { name: 'Save variable', exact: true });
  await expect(save).toBeDisabled();
  await page.getByLabel('Value', { exact: true }).fill('temporary-value');
  await expect(save).toBeEnabled();
  await page.getByLabel('Value', { exact: true }).fill('demo-only-not-a-real-secret');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Rename project', exact: true }).click();
  const rename = page.getByRole('button', { name: 'Save changes', exact: true });
  await expect(rename).toBeDisabled();
  await page.getByLabel('Name', { exact: true }).fill('Caffeinawa renamed');
  await expect(rename).toBeEnabled();
  await page.getByLabel('Name', { exact: true }).fill(' Caffeinawa ');
  await expect(rename).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Compare environments', exact: true }).click();
  await page.getByLabel('Show differences only').uncheck();
  await page.getByRole('button', { name: 'Edit API_KEY in Development', exact: true }).click();
  const compareSave = page.getByRole('button', { name: 'Save to Development', exact: true });
  await expect(compareSave).toBeDisabled();
  await page.getByLabel('Value', { exact: true }).fill('temporary-value');
  await expect(compareSave).toBeEnabled();
  await page.getByLabel('Value', { exact: true }).fill('demo-only-not-a-real-secret');
  await expect(compareSave).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Compare environments' })
    .getByRole('button', { name: 'Close dialog' })
    .click();
  await page.getByRole('button', { name: 'Import .env', exact: true }).click();
  await page.getByLabel('.env file').setInputFiles({
    name: '.env',
    mimeType: 'text/plain',
    buffer: Buffer.from('API_KEY=changed'),
  });
  const importButton = page.getByRole('button', { name: 'Import variables', exact: true });
  await expect(importButton).toBeDisabled();
  await page.getByLabel('Replace values for existing variable names').check();
  await expect(importButton).toBeEnabled();
});

test('organizes tabs and variables with keyboard and pointer input and preserves backup order', async ({
  page,
}) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Organize', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Organize environments and variables' }),
  ).toBeVisible();
  const save = page.getByRole('button', { name: 'Save order', exact: true });
  await expect(save).toBeDisabled();
  const handle = page.getByRole('button', { name: 'Reorder API_KEY', exact: true });
  await handle.press('ArrowDown');
  await expect(save).toBeEnabled();
  await handle.press('ArrowUp');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'Reorder Production', exact: true }).press('ArrowLeft');
  const source = (await handle.boundingBox())!;
  const target = (await page
    .locator('.organize-variable-row')
    .filter({ has: page.getByText('DATABASE_URL', { exact: true }) })
    .boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 100, target.y + target.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.organize-variable-row code')).toHaveText([
    'APP_URL',
    'DATABASE_URL',
    'API_KEY',
  ]);
  await mkdir('.local', { recursive: true });
  await page.screenshot({ path: '.local/organize-desktop.png', fullPage: true });
  await save.click();
  await expect(page.getByRole('heading', { name: 'Environment variables' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveText(['Development', 'Production', 'Staging']);
  await expect(page.getByRole('tab', { name: 'Development', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByLabel('Sort variables')).toHaveValue('custom');
  await expect(page.locator('.variable-row code')).toHaveText([
    'APP_URL',
    '••••••••••••••••',
    'DATABASE_URL',
    '••••••••••••••••',
    'API_KEY',
    '••••••••••••••••',
  ]);
  await page.getByRole('tab', { name: 'Staging', exact: true }).click();
  await expect(page.getByLabel('Sort variables')).toHaveValue('name-asc');
  await page.getByLabel('Sort variables').selectOption('custom');
  await expect(page.locator('.variable-key code')).toHaveText([
    'APP_URL',
    'API_KEY',
    'DATABASE_URL',
  ]);
  await page.getByRole('link', { name: 'Backups & recovery', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download encrypted backup', exact: true }).click();
  const backup = await downloaded;
  const bundle = await readBackup(
    await readFile((await backup.path())!, 'utf8'),
    'envharbor demo passphrase',
  );
  const service = bundle.services.find((service) => service.name === 'Storefront')!;
  const environments = bundle.environments.filter(
    (environment) => environment.service_id === service.id,
  );
  expect(environments.map((environment) => environment.name)).toEqual([
    'Development',
    'Production',
    'Staging',
  ]);
  expect(
    environments
      .find((environment) => environment.name === 'Development')!
      .variables.map((row) => row.key),
  ).toEqual(['APP_URL', 'DATABASE_URL', 'API_KEY']);
  expect(
    environments
      .find((environment) => environment.name === 'Staging')!
      .variables.map((row) => row.key),
  ).toEqual(['APP_URL', 'API_KEY', 'DATABASE_URL']);
  await page.getByRole('link', { name: 'Caffeinawa', exact: true }).click();
  for (const project of ['Caffeinawa', 'Portfolio']) {
    if (project === 'Portfolio')
      await page.getByRole('button', { name: 'Open Portfolio', exact: true }).click();
    await expect(page.getByRole('heading', { name: project, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Delete project', exact: true }).click();
    await page.getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Delete this item?' })).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'Backups & recovery', exact: true }).click();
  await page
    .getByLabel('Encrypted backup file', { exact: true })
    .setInputFiles((await backup.path())!);
  const restoreCredential = page.getByLabel('Backup master passphrase', { exact: true });
  await restoreCredential.fill('not the backup passphrase');
  await page.getByRole('button', { name: 'Review restore', exact: true }).click();
  await page.getByRole('button', { name: 'Restore backup', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Restore failed.');
  await expect(restoreCredential).toBeFocused();
  await expect(restoreCredential).toHaveValue('');
  await restoreCredential.fill('envharbor demo passphrase');
  await page.getByRole('button', { name: 'Review restore', exact: true }).click();
  await page.getByRole('button', { name: 'Restore backup', exact: true }).click();
  await expect(page.getByText('Backup restored securely.', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Caffeinawa', exact: true }).click();
  await expect(page.getByRole('tab')).toHaveText(['Development', 'Production', 'Staging']);
  await expect(page.getByLabel('Sort variables')).toHaveValue('custom');
  await expect(page.locator('.variable-key code')).toHaveText([
    'APP_URL',
    'DATABASE_URL',
    'API_KEY',
  ]);
});

test('supports touch move controls and clears unsaved organization across tabs on lock', async ({
  page,
  context,
}) => {
  await unlock(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Organize', exact: true }).click();
  const source = page.getByRole('button', { name: 'Reorder Development', exact: true });
  await source.scrollIntoViewIfNeeded();
  const start = (await source.boundingBox())!;
  const end = (await page
    .locator('.organize-environment')
    .filter({ has: page.getByText('Production', { exact: true }) })
    .boundingBox())!;
  await source.dispatchEvent('pointerdown', {
    pointerId: 7,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: start.x + start.width / 2,
    clientY: start.y + start.height / 2,
  });
  await page.dispatchEvent('body', 'pointermove', {
    pointerId: 7,
    pointerType: 'touch',
    isPrimary: true,
    clientX: end.x + end.width / 2,
    clientY: end.y + end.height / 2,
  });
  await page.dispatchEvent('body', 'pointerup', {
    pointerId: 7,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: end.x + end.width / 2,
    clientY: end.y + end.height / 2,
  });
  await expect(page.locator('.organize-environment > span:not(.order-handle-wrap)')).toHaveText([
    'Staging',
    'Production',
    'Development',
  ]);
  await expect(page.getByRole('heading', { name: 'Variables in Development' })).toBeVisible();
  const grip = page.getByRole('button', { name: 'Reorder API_KEY', exact: true });
  await grip.click();
  await page
    .getByRole('group', { name: 'Move API_KEY', exact: true })
    .getByRole('button', { name: 'Move to end', exact: true })
    .click();
  await expect(page.locator('.organize-variable-row code')).toHaveText([
    'APP_URL',
    'DATABASE_URL',
    'API_KEY',
  ]);
  await page.screenshot({ path: '.local/organize-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Keep organizing', exact: true }).click();
  const second = await context.newPage();
  await unlock(second);
  await second.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Organize environments and variables' }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});

test('keeps the order draft when browser history changes and confirms discard', async ({
  page,
}) => {
  await unlock(page);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Caffeinawa', exact: true }).click();
  await page.getByRole('button', { name: 'Organize', exact: true }).click();
  await page.getByRole('button', { name: 'Reorder API_KEY', exact: true }).press('ArrowDown');
  await expect(page.locator('aside.sidebar')).toHaveAttribute('inert', '');
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Organize environments and variables' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});

test('opens the library first, remembers a workspace, and organizes projects without changing selection', async ({
  page,
}) => {
  await unlock(page);
  await page.getByRole('tab', { name: 'Production', exact: true }).click();
  await page.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await page.getByLabel('Master passphrase', { exact: true }).fill('envharbor demo passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Production', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Reorder Caffeinawa', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('link', { name: 'Project Library', exact: true }).click();
  await page.screenshot({ path: '.local/project-library.png', fullPage: true });
  await page.getByRole('button', { name: 'Organize projects', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'Save order', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Reorder Caffeinawa', exact: true }).press('End');
  await expect(page.locator('.organize-project-row strong')).toHaveText([
    'Portfolio',
    'Caffeinawa',
  ]);
  await page.getByRole('button', { name: 'Save order', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Project Library', exact: true })).toBeVisible();
  await expect(page.locator('.project-library-item strong')).toHaveText([
    'Portfolio',
    'Caffeinawa',
  ]);
  await expect(page.locator('.project-link span')).toHaveText(['Portfolio', 'Caffeinawa']);
  await page.getByRole('button', { name: 'Open Caffeinawa', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Production', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('link', { name: 'Backups & recovery', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download encrypted backup', exact: true }).click();
  const backup = await downloaded;
  const bundle = await readBackup(
    await readFile((await backup.path())!, 'utf8'),
    'envharbor demo passphrase',
  );
  expect(bundle.projects.map((project) => project.name)).toEqual(['Portfolio', 'Caffeinawa']);
  await page.getByRole('link', { name: 'Caffeinawa', exact: true }).click();
  await expect(page.getByLabel('Backup reminder')).toHaveCount(0);
  await page.reload();
  await page.getByLabel('Master passphrase', { exact: true }).fill('envharbor demo passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Project Library', exact: true })).toBeVisible();
});
test('drags projects on desktop and supports mobile move controls with discard confirmation', async ({
  page,
}) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Organize projects', exact: true }).click();
  const handle = page.getByRole('button', { name: 'Reorder Caffeinawa', exact: true });
  const start = (await handle.boundingBox())!,
    end = (await page.locator('.organize-project-row').last().boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.organize-project-row strong')).toHaveText([
    'Portfolio',
    'Caffeinawa',
  ]);
  await page.setViewportSize({ width: 375, height: 812 });
  await handle.click();
  await page
    .getByRole('group', { name: 'Move Caffeinawa', exact: true })
    .getByRole('button', { name: 'Move to start', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Save order', exact: true })).toBeDisabled();
  await handle.press('End');
  await page.screenshot({ path: '.local/project-organizer-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Environment variables', exact: true }),
  ).toBeVisible();
});

test('creates an empty project from the library and opens its new service and environments', async ({
  page,
}) => {
  await unlock(page);
  await page.getByRole('link', { name: 'Project Library', exact: true }).click();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Synthetic new project');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create project', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Synthetic new project', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add service', exact: true }).last().click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('API');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create service', exact: true })
    .click();
  await expect(page.getByText('Give this service an environment.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create suggested environments', exact: true }).click();
  await expect(page.getByRole('tab')).toHaveText(['Development', 'Staging', 'Production']);
  await expect(page.getByRole('tab', { name: 'Development', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByRole('heading', { name: 'Environment variables', exact: true }),
  ).toBeVisible();
});

async function addSyntheticServices(page: Page) {
  for (const name of ['API', 'Worker']) {
    await page.getByRole('button', { name: 'Add service', exact: true }).first().click();
    await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill(name);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Create service', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'Storefront', exact: true }).click();
}
test('organizes services with dragging and preserves selection and encrypted backup restore order', async ({
  page,
}) => {
  await unlock(page);
  await expect(page.getByRole('button', { name: 'Organize services', exact: true })).toBeDisabled();
  await addSyntheticServices(page);
  await page.getByRole('tab', { name: 'Production', exact: true }).click();
  await page.getByRole('button', { name: 'Organize services', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save order', exact: true })).toBeDisabled();
  const source = page.getByRole('button', { name: 'Reorder Storefront', exact: true });
  const start = (await source.boundingBox())!,
    end = (await page.locator('[data-order-group="services"]').last().boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('[data-order-group="services"] strong')).toHaveText([
    'API',
    'Worker',
    'Storefront',
  ]);
  await page.getByRole('button', { name: 'Save order', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Environment variables', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.service-nav a')).toHaveText(['API', 'Worker', 'Storefront']);
  await expect(page.getByRole('tab', { name: 'Production', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('link', { name: 'Backups & recovery', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download encrypted backup', exact: true }).click();
  const backup = await downloaded,
    bundle = await readBackup(
      await readFile((await backup.path())!, 'utf8'),
      'envharbor demo passphrase',
    );
  expect(bundle.services.map((service) => service.name)).toEqual(['API', 'Worker', 'Storefront']);
  for (const project of ['Caffeinawa', 'Portfolio']) {
    await page.getByRole('link', { name: project, exact: true }).click();
    await page.getByRole('button', { name: 'Delete project', exact: true }).click();
    await page.getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'Backups & recovery', exact: true }).click();
  await page
    .getByLabel('Encrypted backup file', { exact: true })
    .setInputFiles((await backup.path())!);
  await page
    .getByLabel('Backup master passphrase', { exact: true })
    .fill('envharbor demo passphrase');
  await page.getByRole('button', { name: 'Review restore', exact: true }).click();
  await page.getByRole('button', { name: 'Restore backup', exact: true }).click();
  await expect(page.getByText('Backup restored securely.', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Caffeinawa', exact: true }).click();
  await expect(page.locator('.service-nav a')).toHaveText(['API', 'Worker', 'Storefront']);
});
test('supports mobile service move controls, preserves history drafts, and clears them across tabs on lock', async ({
  page,
  context,
}) => {
  await unlock(page);
  await addSyntheticServices(page);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Caffeinawa', exact: true }).click();
  await page.getByRole('button', { name: 'Organize services', exact: true }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  const handle = page.getByRole('button', { name: 'Reorder Storefront', exact: true });
  await handle.click();
  await page
    .getByRole('group', { name: 'Move Storefront', exact: true })
    .getByRole('button', { name: 'Move to end', exact: true })
    .click();
  await expect(page.locator('[data-order-group="services"] strong')).toHaveText([
    'API',
    'Worker',
    'Storefront',
  ]);
  await handle.press('Home');
  await expect(page.getByRole('button', { name: 'Save order', exact: true })).toBeDisabled();
  await handle.press('End');
  await page.screenshot({ path: '.local/service-organizer-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Organize services', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Keep organizing', exact: true }).click();
  const second = await context.newPage();
  await unlock(second);
  await second.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Organize services', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeVisible();
});
