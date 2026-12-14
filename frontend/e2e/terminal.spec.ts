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
    await expect(page.getByText('Global Watchlist (Live Stream)')).toBeVisible();
    await expect(page.getByText('Live Feed & Latency Telemetry')).toBeVisible();
    await expect(page.getByRole('button', { name: 'CRYPTO' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'INDIA' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'USA' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('streams WebSocket ticker events live without clicking Refresh Feed', async ({ page }) => {
    // Provide controlled WebSocket stream so CI/offline environments deterministically verify tick-to-screen live updates
    await page.addInitScript(() => {
      const OrigWS = window.WebSocket;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).WebSocket = class MockCoinbaseWS {
        onopen: (() => void) | null = null;
        onmessage: ((evt: { data: string }) => void) | null = null;
        onclose: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readyState = 1;
        constructor(url: string) {
          if (!url.includes('coinbase') && !url.includes('kraken') && !url.includes('binance')) {
            return new OrigWS(url) as unknown as MockCoinbaseWS;
          }
          setTimeout(() => {
            this.onopen?.();
            this.onmessage?.({
              data: JSON.stringify({
                type: 'ticker',
                sequence: 500001,
                product_id: 'BTC-USD',
                price: '101456.78',
                open_24h: '100000.00',
                high_24h: '102000.00',
                low_24h: '99500.00',
                volume_24h: '9500.1',
                last_size: '0.02',
                time: new Date().toISOString(),
              }),
            });
          }, 120);
        }
        send() {}
        close() {}
      };
    });

    await page.goto('/');
    await expect(page.getByText('LIVE STREAMING')).toBeVisible();
    await expect(page.getByText('101,456.78').first()).toBeVisible();
  });

  test('switching from BTCUSD to ETHUSD synchronizes title, chart, strategy, and blocks stale BTCUSD metadata', async ({ page }) => {
    await page.addInitScript(() => {
      const OrigWS = window.WebSocket;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).WebSocket = class MockDualPairWS {
        onopen: (() => void) | null = null;
        onmessage: ((evt: { data: string }) => void) | null = null;
        onclose: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readyState = 1;
        constructor(url: string) {
          if (!url.includes('coinbase') && !url.includes('kraken') && !url.includes('binance')) {
            return new OrigWS(url) as unknown as MockDualPairWS;
          }
          setTimeout(() => {
            this.onopen?.();
            // Emit BTC-USD continuously plus ETH-USD ticks to prove non-selected WS ticks never overwrite active title/quote
            setInterval(() => {
              this.onmessage?.({
                data: JSON.stringify({
                  type: 'ticker',
                  sequence: Date.now(),
                  product_id: 'BTC-USD',
                  price: '99123.45',
                  open_24h: '98000.00',
                  high_24h: '99500.00',
                  low_24h: '97500.00',
                  time: new Date().toISOString(),
                }),
              });
              this.onmessage?.({
                data: JSON.stringify({
                  type: 'ticker',
                  sequence: Date.now() + 1,
                  product_id: 'ETH-USD',
                  price: '1439.50',
                  open_24h: '1478.00',
                  high_24h: '1489.00',
                  low_24h: '1435.00',
                  time: new Date().toISOString(),
                }),
              });
            }, 120);
          }, 80);
        }
        send() {}
        close() {}
      };
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /BTCUSD — Bitcoin/ })).toBeVisible();

    // Switch instrument selector from BTCUSD to ETHUSD
    await page.getByLabel('Global Instrument Selector').selectOption('CRYPTO:ETHUSD');

    await expect(page.getByRole('heading', { name: /ETHUSD — Ethereum/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /BTCUSD — Bitcoin/ })).toHaveCount(0);
    await expect(page.getByText('COINBASE:ETHUSD').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Quantitative Signal Analysis — ETHUSD' })).toBeVisible();
    await expect(page.getByText('1,439.50').first()).toBeVisible();
  });

  test('V5.2 STRICT_EXCHANGE blocks Kraken spoofing and AUTO_FALLBACK updates exchange & TradingView link together', async ({ page }) => {
    await page.addInitScript(() => {
      const OrigWS = window.WebSocket;
      // @ts-expect-error test mock
      window.WebSocket = class MockWS {
        readyState = 1;
        onopen: (() => void) | null = null;
        onmessage: ((evt: { data: string }) => void) | null = null;
        onclose: ((evt: { code: number; reason: string }) => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(public url: string) {
          setTimeout(() => {
            this.onopen?.();
            if (url.includes('coinbase')) {
              this.onmessage?.({
                data: JSON.stringify({
                  type: 'ticker',
                  sequence: Date.now(),
                  product_id: 'BTC-USD',
                  price: '46491.26',
                  open_24h: '46000.00',
                  time: new Date().toISOString(),
                }),
              });
              // Simulate Coinbase drop 350ms later
              setTimeout(() => {
                this.readyState = 3;
                this.onclose?.({ code: 1006, reason: 'Drop test' });
              }, 350);
            } else if (url.includes('kraken')) {
              setTimeout(() => {
                this.onmessage?.({
                  data: JSON.stringify({
                    channel: 'ticker',
                    data: [{ symbol: 'BTC/USD', last: 46500.6, open: 46000 }],
                  }),
                });
              }, 80);
            }
          }, 50);
        }
        send() {}
        close() {
          this.readyState = 3;
        }
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSED = 3;
      };
      void OrigWS;
    });

    await page.goto('/');
    // Default Strict Exchange keeps COINBASE:BTCUSD and never displays Kraken price 46,500.60
    await expect(page.getByLabel('Provider Mode')).toHaveValue('STRICT_EXCHANGE');
    await expect(page.getByText('46,491.26').first()).toBeVisible();
    await expect(page.getByText('TV: COINBASE:BTCUSD').first()).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByText('46,500.60')).toHaveCount(0);

    // Switch to AUTO_FALLBACK -> reconnects and accepts Kraken, updating BOTH price & TV: KRAKEN:BTCUSD
    await page.getByLabel('Provider Mode').selectOption('AUTO_FALLBACK');
    await expect(page.getByText('TV: KRAKEN:BTCUSD').first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('46,500.60').first()).toBeVisible({ timeout: 5000 });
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
    await expect(page.getByRole('button', { name: 'Test Connection' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Setup Guide' }).first()).toBeVisible();

    await page.goto('/terminal');
    await expect(page.getByRole('heading', { name: 'LI Execution Terminal' })).toBeVisible();
    await expect(page.getByRole('button', { name: /SELL \(Exit Long Only\)/ })).toBeVisible();

    await page.goto('/live-stream');
    await expect(page.getByRole('heading', { name: 'Session Configuration & Controls' })).toBeVisible();
  });

  test('responsive mobile viewport shows navigation drawer toggle and quick nav with zero overflow', async ({ page }) => {
    for (const vp of [
      { width: 320, height: 568 },
      { width: 375, height: 667 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(hasOverflow).toBe(false);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menuBtn = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menuBtn).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Mobile Quick Navigation' })).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
  });

  test('PWA manifest, icons, offline page, and network-only-financial service worker pass validation', async ({ page, request }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe('Liquidity Intelligence');
    expect(manifest.display).toBe('standalone');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const path of [
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/icon-maskable-512.png',
      '/icons/apple-touch-icon.png',
      '/sw.js',
      '/offline.html',
    ]) {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
    }

    const swText = await (await request.get('/sw.js')).text();
    expect(swText).toContain("url.pathname.startsWith('/api/')");

    await page.goto('/offline.html');
    await expect(page.getByText('OFFLINE · DATA UNAVAILABLE')).toBeVisible();
  });
});
