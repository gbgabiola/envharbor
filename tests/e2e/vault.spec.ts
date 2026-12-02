import { test, expect, type Page } from '@playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
async function unlock(page: Page) {
  await page.goto('/');
  await page.getByLabel('Master passphrase', { exact: true }).fill('envharbor demo passphrase');
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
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
    .getByRole('button', { name: 'Copy API_KEY from Development to Production', exact: true })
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
