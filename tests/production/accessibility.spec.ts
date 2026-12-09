import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, unlock } from './vault-fixture';
async function accessible(page: Parameters<typeof fixture>[0]) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.map(({ id, description, nodes }) => ({
      id,
      description,
      elements: nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}
test('supports accessible locked access, desktop variables, editing, and dark appearance', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Unlock vault', exact: true })).toBeEnabled();
  await accessible(page);
  await unlock(page);
  await accessible(page);
  await page.getByRole('button', { name: 'Edit DATABASE_URL', exact: true }).click();
  await accessible(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.screenshot({ path: '.local/passphrase-settings.png', fullPage: true });
  await page.getByRole('button', { name: 'dark', exact: true }).click();
  await accessible(page);
});
test('supports accessible mobile comparison and service organization', async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await unlock(page);
  await accessible(page);
  await page.getByRole('button', { name: 'Compare environments', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: 'Organize services', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Organize services', exact: true })).toBeVisible();
  await accessible(page);
});
