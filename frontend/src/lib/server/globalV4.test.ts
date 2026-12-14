import { describe, expect, it, vi } from 'vitest';
import { getGlobalInstrumentById } from '@liquidity-intelligence/strategy-engine';

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { NextRequest } from 'next/server';
import { GET as getHealth } from '@/app/api/health/route';
import { POST as assistantChat } from '@/app/api/assistant/chat/route';
import { isDemoModeEnabled } from '@/lib/server/auth';
import {
  fetchGlobalCandlesWithFallback,
  fetchGlobalQuoteWithFallback,
} from '@/lib/server/marketData/providerRouter';

describe('V4 Production Data Purity, Real Providers & Fallback Integrity', () => {
  it('defaults NEXT_PUBLIC_DEMO_MODE to false in production environment check', () => {
    const prev = process.env.NEXT_PUBLIC_DEMO_MODE;
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    expect(isDemoModeEnabled()).toBe(false);
    if (prev !== undefined) process.env.NEXT_PUBLIC_DEMO_MODE = prev;
  });

  it('parses official Coinbase public ticker & candles and falls back to Kraken on Coinbase failure without synthetic data', async () => {
    const btc = getGlobalInstrumentById('CRYPTO:BTCUSD')!;

    const coinbaseMockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('exchange.coinbase.com') && url.includes('/ticker')) {
        return new Response(JSON.stringify({ price: '98500.50', volume: '1234.5', time: '2026-12-14T16:00:00Z' }), { status: 200 });
      }
      if (url.includes('exchange.coinbase.com') && url.includes('/stats')) {
        return new Response(JSON.stringify({ open: '97000.00', high: '99000.00', low: '96500.00' }), { status: 200 });
      }
      if (url.includes('exchange.coinbase.com') && url.includes('/candles')) {
        return new Response(
          JSON.stringify([
            [1700000900, 98000, 98600, 98100, 98500, 12],
            [1700000000, 97800, 98200, 97900, 98100, 10],
          ]),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const qCb = await fetchGlobalQuoteWithFallback(btc, coinbaseMockFetch);
    expect(qCb.ok).toBe(true);
    expect(qCb.quote?.ltp).toBe(98500.5);
    expect(qCb.quote?.currency).toBe('USD');
    expect(qCb.quote?.isSimulated).toBe(false);

    const cCb = await fetchGlobalCandlesWithFallback(btc, '15m', 50, coinbaseMockFetch);
    expect(cCb.ok).toBe(true);
    expect(cCb.candles.length).toBe(2);
    expect(cCb.candles[0].time).toBeLessThan(cCb.candles[1].time);

    // Simulate Coinbase 503 -> must fall back cleanly to Kraken public API
    const fallbackFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('exchange.coinbase.com')) {
        return new Response('down', { status: 503 });
      }
      if (url.includes('api.kraken.com/0/public/Ticker')) {
        return new Response(
          JSON.stringify({
            error: [],
            result: {
              XXBTZUSD: { c: ['98420.10', '0.5'], o: '97100.00', h: ['98900', '98900'], l: ['96800', '96800'], v: ['100', '500'] },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 503 });
    };
    const qKr = await fetchGlobalQuoteWithFallback(btc, fallbackFetch, 'COINBASE', 'AUTO_FALLBACK');
    expect(qKr.ok).toBe(true);
    expect(qKr.quote?.exchange).toBe('KRAKEN');
    expect(qKr.quote?.ltp).toBe(98420.1);

    // STRICT_EXCHANGE must NEVER silently substitute Kraken when Coinbase fails
    const qStrictFail = await fetchGlobalQuoteWithFallback(
      btc,
      fallbackFetch,
      'COINBASE',
      'STRICT_EXCHANGE',
    );
    expect(qStrictFail.ok).toBe(false);
    expect(qStrictFail.quote).toBeUndefined();

    // If all providers fail, return DATA_UNAVAILABLE / never synthetic prices
    const allDownFetch: typeof fetch = async () => new Response('down', { status: 503 });
    const qFail = await fetchGlobalQuoteWithFallback(btc, allDownFetch);
    expect(qFail.ok).toBe(false);
    expect(qFail.quote).toBeUndefined();
  });

  it('requires API key for unconfigured US stocks (AUTHENTICATION_REQUIRED, zero fake prices)', async () => {
    const aapl = getGlobalInstrumentById('USA:AAPL')!;
    const res = await fetchGlobalQuoteWithFallback(aapl, async () => new Response('{}', { status: 404 }));
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe('AUTHENTICATION_REQUIRED');
  });

  it('reports health diagnostics and answers global session queries accurately', async () => {
    const hRes = await getHealth();
    expect(hRes.status).toBe(200);
    const hJson = await hRes.json();
    expect(hJson.liveTradingEnabled).toBe(false);
    expect(Array.isArray(hJson.marketDataProviders)).toBe(true);
    expect(hJson.globalAutoSelection).toBeTruthy();

    const chatRes = await assistantChat(
      new NextRequest('http://localhost:3000/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ message: 'Which markets are currently open and when is next opening?' }),
      }),
    );
    expect(chatRes.status).toBe(200);
    const chatJson = await chatRes.json();
    expect(chatJson.toolCallsUsed).toContain('global.sessions()');
    expect(chatJson.reply).toContain('CRYPTO');
  });
});
