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

test.describe('Liquidity Intelligence V4 Global Terminal E2E Suite', () => {
  test('API health disables synthetic demo mode by default and locks live execution', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.status).toBe('OK');
    expect(body.liveTradingEnabled).toBe(false);
    expect(body.demoMode).toBe(false);
    expect(Array.isArray(body.marketDataProviders)).toBe(true);
  });

  test('all 16 routes render cleanly without synthetic demo header banner', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    for (const route of ALL_ROUTES) {
      await page.goto(route);
      await expect(page.locator('header').first()).toBeVisible();
      await expect(page.getByText('DEMO / SIMULATED MODE')).toHaveCount(0);
    }

    await page.goto('/');
    await expect(page.getByText('Global Watchlist')).toBeVisible();
    await expect(page.getByRole('button', { name: 'CRYPTO' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'INDIA' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'USA' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('authentication, market switching, capital calculator, brokers NOT_CONNECTED check, and live stream UI work', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Start Session' }).click();
    await page.waitForURL('**/');

    // Switch to USA shows truthful DATA_UNAVAILABLE / AUTHENTICATION_REQUIRED when API key missing
    await page.getByRole('button', { name: 'USA' }).click();
    await expect(page.getByText('DATA_UNAVAILABLE').first()).toBeVisible();

    await page.goto('/capital');
    await page.getByRole('button', { name: 'Calculate Permissible Lots & Risk' }).click();
    await expect(page.getByText('ALLOW_TRADE')).toBeVisible();

    await page.goto('/brokers');
    await expect(page.getByRole('heading', { name: 'Groww Trading API' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Angel One SmartAPI' })).toBeVisible();
    await expect(page.getByText('MockBroker (Paper & Demo Engine)')).toHaveCount(0);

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
