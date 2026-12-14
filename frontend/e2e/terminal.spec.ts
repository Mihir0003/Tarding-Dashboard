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

test.describe('Liquidity Intelligence V3 Production Verification Suite', () => {
  test('API health endpoint reports OK with live trading locked', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.status).toBe('OK');
    expect(body.liveTradingEnabled).toBe(false);
    expect(body.demoMode).toBe(true);
  });

  test('all 16 application routes and charts render cleanly without runtime errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    for (const route of ALL_ROUTES) {
      await page.goto(route);
      await expect(page.locator('header').first()).toBeVisible();
      await expect(page.getByText('DEMO / SIMULATED MODE')).toBeVisible();
    }

    // Verify chart canvas renders on dashboard
    await page.goto('/');
    await expect(page.locator('canvas').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('authentication, capital calculator, paper trading, broker UI, and live stream UI work', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Start Session' }).click();
    await page.waitForURL('**/');

    await page.goto('/capital');
    await page.getByRole('button', { name: 'Calculate Permissible Lots & Risk' }).click();
    await expect(page.getByText('ALLOW_TRADE')).toBeVisible();

    await page.goto('/paper-trading');
    await expect(page.getByRole('heading', { name: 'Paper Trading Simulator' })).toBeVisible();

    await page.goto('/brokers');
    await expect(page.getByRole('heading', { name: 'Groww Trading API' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Angel One SmartAPI' })).toBeVisible();

    await page.goto('/live-stream');
    await expect(page.getByRole('heading', { name: 'Session Configuration & Controls' })).toBeVisible();
  });

  test('responsive mobile viewport shows navigation drawer toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menuBtn = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
  });
});
