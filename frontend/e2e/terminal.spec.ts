import { expect, test } from '@playwright/test';

const ALL_ROUTES = [
  '/',
  '/terminal',
  '/live-stream',
  '/assistant',
  '/option-chain',
  '/market-intelligence',
  '/brokers',
  '/capital',
  '/positions',
  '/orders',
  '/paper-trading',
  '/backtesting',
  '/journal',
  '/analytics',
  '/settings',
  '/system-health',
];

test.describe('Liquidity Intelligence V3 Navigation & Smoke Suite', () => {
  test('all 16 application routes render cleanly without console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    for (const route of ALL_ROUTES) {
      await page.goto(route);
      await expect(page.locator('header')).toBeVisible();
      await expect(page.getByText('DEMO / SIMULATED MODE')).toBeVisible();
    }

    expect(errors).toEqual([]);
  });

  test('responsive mobile viewport shows drawer toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menuBtn = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
  });
});
