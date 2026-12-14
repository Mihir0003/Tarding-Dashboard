import { describe, expect, it } from 'vitest';
import {
  getGlobalInstrumentById,
  getTradingViewEquivalent,
} from '@liquidity-intelligence/strategy-engine';
import {
  computeChangeMetrics,
  formatLatencyMs,
} from './marketDataManager';
import { fetchGlobalQuoteWithFallback } from '../server/marketData/providerRouter';

describe('V4.2 Canonical Identity, Change Methodology, Latency Precision & Cache Isolation', () => {
  it('separates BTCUSD, ETHUSD, BTCUSDT, and ETHUSDT canonical metadata and TradingView symbols', () => {
    const btc = getGlobalInstrumentById('CRYPTO:BTCUSD')!;
    const eth = getGlobalInstrumentById('CRYPTO:ETHUSD')!;
    const ethUsdt = getGlobalInstrumentById('CRYPTO:ETHUSDT')!;

    expect(btc.name).toBe('Bitcoin / US Dollar (Coinbase / Kraken)');
    expect(eth.name).toBe('Ethereum / US Dollar (Coinbase / Kraken)');
    expect(btc.baseCurrency).toBe('BTC');
    expect(eth.baseCurrency).toBe('ETH');
    expect(eth.quoteCurrency).toBe('USD');
    expect(ethUsdt.quoteCurrency).toBe('USDT');

    expect(getTradingViewEquivalent(btc)).toBe('COINBASE:BTCUSD');
    expect(getTradingViewEquivalent(eth)).toBe('COINBASE:ETHUSD');
    expect(getTradingViewEquivalent(eth, 'KRAKEN')).toBe('KRAKEN:ETHUSD');
    expect(getTradingViewEquivalent(ethUsdt)).toBe('BINANCE:ETHUSDT');
  });

  it('computes rolling 24h vs UTC daily change accurately and formats sub-ms latency truthfully', () => {
    // Rolling 24H open vs 00:00 UTC daily open yield legitimately different % changes
    const rolling24h = computeChangeMetrics(1438.98, 1477.81, 2);
    expect(rolling24h).toEqual({ absoluteChange: -38.83, percentChange: -2.63 });

    const dailyUtc = computeChangeMetrics(1438.87, 1469.38, 2);
    expect(dailyUtc).toEqual({ absoluteChange: -30.51, percentChange: -2.08 });

    expect(formatLatencyMs(null)).toBe('N/A');
    expect(formatLatencyMs(0.01)).toBe('< 0.1 ms');
    expect(formatLatencyMs(0.18)).toBe('0.18 ms');
    expect(formatLatencyMs(24.7)).toBe('25 ms');
  });

  it('isolates exchange caches between Coinbase and Kraken for the same instrument', async () => {
    const eth = getGlobalInstrumentById('CRYPTO:ETHUSD')!;
    const cbFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('coinbase') && url.includes('/ticker')) {
        return new Response(JSON.stringify({ price: '1440.00', time: '2026-12-14T18:00:00Z' }), { status: 200 });
      }
      if (url.includes('coinbase') && url.includes('/stats')) {
        return new Response(JSON.stringify({ open: '1470.00', high: '1485.00', low: '1435.00' }), { status: 200 });
      }
      if (url.includes('kraken')) {
        return new Response(
          JSON.stringify({ error: [], result: { XETHZUSD: { c: ['1441.25', '1'], o: '1469.00', h: ['1486', '1486'], l: ['1434', '1434'], v: ['1', '2'] } } }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const qCb = await fetchGlobalQuoteWithFallback(eth, cbFetch, 'COINBASE');
    const qKr = await fetchGlobalQuoteWithFallback(eth, cbFetch, 'KRAKEN');
    expect(qCb.quote?.exchange).toBe('COINBASE');
    expect(qCb.quote?.ltp).toBe(1440.0);
    expect(qKr.quote?.exchange).toBe('KRAKEN');
    expect(qKr.quote?.ltp).toBe(1441.25);
  });
});
