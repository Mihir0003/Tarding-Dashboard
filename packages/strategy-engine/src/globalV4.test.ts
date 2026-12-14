import { describe, expect, it } from 'vitest';
import {
  aggregateCandlesToTimeframe,
  analyseGlobalInstrument,
  computeBollingerBands,
  computeSMA,
  getGlobalInstrumentById,
  getMarketSessionSchedule,
  searchGlobalInstruments,
  selectAutoGlobalMarket,
} from './index.js';

describe('V4 Global Instruments, Sessions (w/ DST), Indicators & Multi-Asset Analysis', () => {
  it('distinguishes XAUUSD Spot from MCX Gold Futures and exchange-specific Crypto pairs', () => {
    const xau = getGlobalInstrumentById('CMD:XAUUSD')!;
    const mcxGold = getGlobalInstrumentById('MCX:GOLD')!;
    expect(xau.currency).toBe('USD');
    expect(xau.assetClass).toBe('COMMODITY_SPOT');
    expect(mcxGold.currency).toBe('INR');
    expect(mcxGold.assetClass).toBe('MCX_FUTURES');

    const btcUsd = getGlobalInstrumentById('CRYPTO:BTCUSD')!;
    const btcUsdt = getGlobalInstrumentById('CRYPTO:BTCUSDT')!;
    expect(btcUsd.exchange).toBe('COINBASE');
    expect(btcUsdt.exchange).toBe('BINANCE');

    expect(searchGlobalInstruments('NVIDIA', 'USA').some((i) => i.symbol === 'NVDA')).toBe(true);
    expect(searchGlobalInstruments('EURUSD', 'FOREX').length).toBe(1);
  });

  it('handles US Daylight Saving Time (EDT vs EST), US holidays, India holidays, Forex weekend & Crypto 24/7', () => {
    // July 15, 2026 15:00 UTC => 11:00 EDT (US OPEN, DST active)
    const summerUs = getMarketSessionSchedule('USA', new Date('2026-07-15T15:00:00Z'));
    expect(summerUs.isDstActive).toBe(true);
    expect(summerUs.isOpen).toBe(true);
    expect(summerUs.phase).toBe('OPEN');

    // Dec 15, 2026 14:45 UTC => 09:45 EST (US OPEN, DST inactive)
    const winterUs = getMarketSessionSchedule('USA', new Date('2026-12-15T14:45:00Z'));
    expect(winterUs.isDstActive).toBe(false);
    expect(winterUs.isOpen).toBe(true);

    // US Thanksgiving Nov 26, 2026
    const usHoliday = getMarketSessionSchedule('USA', new Date('2026-11-26T16:00:00Z'));
    expect(usHoliday.isHoliday).toBe(true);
    expect(usHoliday.phase).toBe('HOLIDAY');

    // India Independence/Gandhi holiday Oct 2, 2026
    const indiaHoliday = getMarketSessionSchedule('INDIA', new Date('2026-10-02T05:00:00Z'));
    expect(indiaHoliday.isHoliday).toBe(true);
    expect(indiaHoliday.isOpen).toBe(false);

    // Forex Saturday closed vs Crypto 24/7 open
    const sat = new Date('2026-12-12T12:00:00Z');
    expect(getMarketSessionSchedule('FOREX', sat).isOpen).toBe(false);
    expect(getMarketSessionSchedule('CRYPTO', sat).isOpen).toBe(true);
  });

  it('auto-selects open market with available provider without altering brokers', () => {
    // Saturday -> India/USA/FX closed, Crypto open & available
    const autoSat = selectAutoGlobalMarket({
      now: new Date('2026-12-12T12:00:00Z'),
      providerAvailableByRegion: { INDIA: true, USA: true, CRYPTO: true },
    });
    expect(autoSat.selectedRegion).toBe('CRYPTO');
    expect(autoSat.selectedInstrumentId).toBe('CRYPTO:BTCUSD');

    // India market hours Tuesday 10:00 IST (04:30 UTC) with India provider ready
    const autoIndia = selectAutoGlobalMarket({
      now: new Date('2026-12-15T04:30:00Z'),
      providerAvailableByRegion: { INDIA: true, CRYPTO: true },
    });
    expect(autoIndia.selectedRegion).toBe('INDIA');
    expect(autoIndia.selectedInstrumentId).toBe('INDIA:NIFTY50');
  });

  it('computes SMA, Bollinger Bands, aggregates timeframes, and enforces NO_TRADE/no-CE on international assets', () => {
    const sma = computeSMA([10, 20, 30, 40, 50], 3);
    expect(sma).toEqual([null, null, 20, 30, 40]);

    const bb = computeBollingerBands([10, 12, 11, 13, 12, 14, 15], 3, 2);
    expect(bb.middle[2]).toBeCloseTo(11, 2);
    expect(bb.upper[2]!).toBeGreaterThan(bb.middle[2]!);
    expect(bb.lower[2]!).toBeLessThan(bb.middle[2]!);

    const base1h = Array.from({ length: 6 }, (_, i) => ({
      time: 1700000000 + i * 3600,
      open: 100 + i,
      high: 105 + i,
      low: 99 + i,
      close: 102 + i,
      volume: 10,
      isClosed: true,
    }));
    const agg2h = aggregateCandlesToTimeframe(base1h, 7200);
    expect(agg2h.length).toBeLessThanOrEqual(4);

    const btc = getGlobalInstrumentById('CRYPTO:BTCUSD')!;
    const noData = analyseGlobalInstrument({
      instrument: btc,
      timeframe: '15m',
      higherTimeframe: '1h',
      candles: [],
      htfCandles: [],
      providerName: 'None',
      freshness: 'DATA_UNAVAILABLE',
      marketSession: 'OPEN',
    });
    expect(noData.state).toBe('NO_TRADE');

    const bullCandles = Array.from({ length: 40 }, (_, i) => ({
      time: 1700000000 + i * 900,
      open: 90000 + i * 100,
      high: 90120 + i * 100,
      low: 89950 + i * 100,
      close: 90090 + i * 100,
      volume: 25,
      isClosed: true,
    }));
    const bullAnalysis = analyseGlobalInstrument({
      instrument: btc,
      timeframe: '15m',
      higherTimeframe: '1h',
      candles: bullCandles,
      htfCandles: bullCandles,
      providerName: 'Coinbase Exchange Public API',
      freshness: 'LIVE',
      marketSession: 'OPEN',
    });
    expect(bullAnalysis.state).toBe('LONG_SETUP');
    expect(bullAnalysis.state).not.toBe('BUY_CE');
    expect(bullAnalysis.isAnalysisOnly).toBe(true);
  });
});
