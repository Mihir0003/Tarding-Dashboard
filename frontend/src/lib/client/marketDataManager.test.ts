import { afterEach, describe, expect, it, vi } from 'vitest';
import { Candle } from '@liquidity-intelligence/shared-types';
import {
  applyTickToCandle,
  computeReconnectDelayMs,
  getMarketDataManager,
  isFeedStale,
  parseBinanceTickerMessage,
  parseCoinbaseTickerMessage,
  parseKrakenTickerMessage,
  shouldAcceptTickForActiveStream,
  supportsBrowserWebSocket,
} from './marketDataManager';

describe('V4.1 MarketDataManager Streaming, Candles, Stale Guards & Reconnection', () => {
  it('parses official Coinbase, Kraken, and Binance WebSocket ticker messages and rejects invalid prices', () => {
    const cb = parseCoinbaseTickerMessage(
      {
        type: 'ticker',
        sequence: 9912345,
        product_id: 'BTC-USD',
        price: '101250.75',
        open_24h: '99500.00',
        high_24h: '101900.00',
        low_24h: '98800.00',
        volume_24h: '18540.2',
        last_size: '0.025',
        time: '2026-12-14T17:30:01.123Z',
      },
      Date.parse('2026-12-14T17:30:01.150Z'),
    );
    expect(cb).not.toBeNull();
    expect(cb?.instrumentId).toBe('CRYPTO:BTCUSD');
    expect(cb?.price).toBe(101250.75);
    expect(cb?.sequence).toBe(9912345);
    expect(cb?.lastSize).toBe(0.025);

    // Invalid / zero / non-ticker dropped cleanly
    expect(parseCoinbaseTickerMessage({ type: 'heartbeat', product_id: 'BTC-USD' })).toBeNull();
    expect(
      parseCoinbaseTickerMessage({ type: 'ticker', product_id: 'BTC-USD', price: '0' }),
    ).toBeNull();

    const kr = parseKrakenTickerMessage({
      channel: 'ticker',
      data: [{ symbol: 'ETH/USD', last: 3820.5, open: 3750, high: 3850, low: 3710, volume: 4200, last_qty: 1.5 }],
    });
    expect(kr?.instrumentId).toBe('CRYPTO:ETHUSD');
    expect(kr?.exchange).toBe('KRAKEN');
    expect(kr?.price).toBe(3820.5);

    const bn = parseBinanceTickerMessage({
      stream: 'btcusdt@ticker',
      data: { e: '24hrTicker', s: 'BTCUSDT', c: '101310.2', o: '100100', h: '101800', l: '99800', v: '12000', Q: '0.15', E: 1765733400000 },
    });
    expect(bn?.instrumentId).toBe('CRYPTO:BTCUSDT');
    expect(bn?.exchange).toBe('BINANCE');
  });

  it('constructs forming candles incrementally, handles boundary rollover, and ignores out-of-order ticks', () => {
    const tfSec = 300; // 5m
    const baseBucket = 1765732800; // divisible by 300
    const initial: Candle[] = [
      {
        time: baseBucket,
        open: 100000,
        high: 100100,
        low: 99950,
        close: 100050,
        volume: 1.5,
        isClosed: false,
      },
    ];

    // Tick inside same 5m candle updates H/L/C and adds real trade volume
    const sameBar = applyTickToCandle(initial, 100250, 0.5, baseBucket + 45, tfSec);
    expect(sameBar.rolledOver).toBe(false);
    expect(sameBar.candles.length).toBe(1);
    expect(sameBar.latestBar.high).toBe(100250);
    expect(sameBar.latestBar.close).toBe(100250);
    expect(sameBar.latestBar.volume).toBe(2.0);
    expect(sameBar.latestBar.isClosed).toBe(false);

    // Out-of-order older tick does not corrupt current bar
    const staleTick = applyTickToCandle(sameBar.candles, 95000, 10, baseBucket - 300, tfSec);
    expect(staleTick.latestBar.close).toBe(100250);
    expect(staleTick.candles.length).toBe(1);

    // Next 5m boundary rolls over, marking prior candle closed & starting fresh bar
    const rollover = applyTickToCandle(sameBar.candles, 100300, null, baseBucket + 305, tfSec);
    expect(rollover.rolledOver).toBe(true);
    expect(rollover.candles.length).toBe(2);
    expect(rollover.candles[0].isClosed).toBe(true);
    expect(rollover.candles[1].open).toBe(100300);
    expect(rollover.candles[1].isClosed).toBe(false);
    expect(rollover.candles[1].volume).toBeNull(); // Never fabricates volume when lastSize is null
  });

  it('detects stale feeds only during open sessions and computes bounded backoff with jitter', () => {
    const now = Date.now();
    expect(isFeedStale(now - 30_000, true, 20_000, now)).toBe(true);
    expect(isFeedStale(now - 5_000, true, 20_000, now)).toBe(false);
    expect(isFeedStale(now - 3_600_000, false, 20_000, now)).toBe(false);

    const delay0 = computeReconnectDelayMs(0, () => 0.5);
    expect(delay0).toBeGreaterThanOrEqual(1000);
    expect(delay0).toBeLessThan(1500);
    const delayMax = computeReconnectDelayMs(10, () => 0.5);
    expect(delayMax).toBeLessThanOrEqual(30_450);

    expect(supportsBrowserWebSocket('CRYPTO:BTCUSD')).toBe(true);
    expect(supportsBrowserWebSocket('USA:AAPL')).toBe(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enforces STRICT_EXCHANGE event isolation, Coinbase heartbeat channel, and AUTO_FALLBACK provider recovery', () => {
    // Pure guard assertions
    expect(
      shouldAcceptTickForActiveStream({
        tickExchange: 'KRAKEN',
        tickInstrumentId: 'CRYPTO:BTCUSD',
        targetInstrumentId: 'CRYPTO:BTCUSD',
        providerMode: 'STRICT_EXCHANGE',
        requestedChannel: 'coinbase',
        activeChannel: 'coinbase',
      }),
    ).toBe(false);

    expect(
      shouldAcceptTickForActiveStream({
        tickExchange: 'KRAKEN',
        tickInstrumentId: 'CRYPTO:BTCUSD',
        targetInstrumentId: 'CRYPTO:BTCUSD',
        providerMode: 'AUTO_FALLBACK',
        requestedChannel: 'coinbase',
        activeChannel: 'kraken',
      }),
    ).toBe(true);

    // Mock WebSocket lifecycle test
    const opened: Array<{ url: string; sent: string[]; triggerOpen: () => void; triggerClose: () => void; triggerMsg: (data: unknown) => void }> = [];
    class FakeWS {
      static OPEN = 1;
      static CONNECTING = 0;
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onclose: ((e: { code: number; reason: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      sent: string[] = [];
      constructor(public url: string) {
        opened.push({
          url,
          sent: this.sent,
          triggerOpen: () => {
            this.readyState = 1;
            this.onopen?.();
          },
          triggerClose: () => {
            this.readyState = 3;
            this.onclose?.({ code: 1006, reason: 'Simulated drop' });
          },
          triggerMsg: (data: unknown) => {
            this.onmessage?.({ data: JSON.stringify(data) });
          },
        });
      }
      send(data: string) {
        this.sent.push(data);
      }
      close() {
        this.readyState = 3;
      }
    }

    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('document', { addEventListener: vi.fn(), visibilityState: 'visible' });
    vi.stubGlobal('WebSocket', FakeWS);

    const mgr = getMarketDataManager();
    const ticks: string[] = [];
    const unsub = mgr.subscribe((t) => ticks.push(`${t.exchange}:${t.price}`));

    // 1. STRICT_EXCHANGE mode with COINBASE
    mgr.ensureConnected('CRYPTO:BTCUSD', 'COINBASE', 'STRICT_EXCHANGE');
    expect(opened.length).toBe(1);
    expect(opened[0].url).toContain('coinbase.com');
    opened[0].triggerOpen();
    expect(opened[0].sent[0]).toContain('"heartbeat"');

    // Dropping Coinbase in STRICT_EXCHANGE MUST NOT open Kraken
    opened[0].triggerClose();
    expect(opened.length).toBe(1);
    expect(mgr.telemetry.exchange).toBe('COINBASE');
    expect(mgr.telemetry.fallbackActive).toBe(false);
    expect(mgr.telemetry.connectionState).toBe('RECONNECTING');

    // 2. AUTO_FALLBACK mode switches atomically to Kraken when Coinbase drops & recovers when Coinbase opens again
    mgr.ensureConnected('CRYPTO:BTCUSD', 'COINBASE', 'AUTO_FALLBACK');
    const cbIdx = opened.length - 1;
    opened[cbIdx].triggerOpen();
    opened[cbIdx].triggerClose();
    expect(opened.some((o) => o.url.includes('kraken.com'))).toBe(true);
    const krSocket = opened[opened.length - 1];
    krSocket.triggerOpen();
    krSocket.triggerMsg({
      channel: 'ticker',
      data: [{ symbol: 'BTC/USD', last: 46500.6, open: 46000 }],
    });
    expect(mgr.telemetry.exchange).toBe('KRAKEN');
    expect(mgr.telemetry.fallbackActive).toBe(true);
    expect(ticks[ticks.length - 1]).toBe('KRAKEN:46500.6');

    unsub();
  });
});
