import { describe, expect, it } from 'vitest';
import {
  computeATR,
  computeEMA,
  computeRSI,
  computeVWAP,
  detectCausalSwings,
} from './indicators.js';
import { Candle } from '@liquidity-intelligence/shared-types';

describe('Technical Indicators', () => {
  it('excludes VWAP when candle volume is missing or zero', () => {
    const candles: Candle[] = [
      { time: 1700000000, open: 100, high: 105, low: 98, close: 103, volume: null, isClosed: true },
      { time: 1700000300, open: 103, high: 107, low: 101, close: 106, volume: 0, isClosed: true },
    ];
    const res = computeVWAP(candles);
    expect(res.available).toBe(false);
    expect(res.values).toEqual([null, null]);
  });

  it('computes VWAP accurately when valid positive volume exists', () => {
    const candles: Candle[] = [
      { time: 1700020000, open: 100, high: 106, low: 98, close: 104, volume: 1000, isClosed: true },
      { time: 1700020300, open: 104, high: 110, low: 102, close: 108, volume: 2000, isClosed: true },
    ];
    const res = computeVWAP(candles);
    expect(res.available).toBe(true);
    expect(res.values[0]).toBeCloseTo((106 + 98 + 104) / 3, 2);
    expect(res.values[1]).not.toBeNull();
  });

  it('computes EMA, RSI, and ATR deterministically', () => {
    const closes = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
    const ema9 = computeEMA(closes, 9);
    const rsi = computeRSI(closes, 14);
    expect(ema9[7]).toBeNull();
    expect(ema9[8]).toBe(108);
    expect(rsi[29]).toBe(100);

    const candles: Candle[] = closes.map((c, i) => ({
      time: 1700000000 + i * 300,
      open: c - 1,
      high: c + 2,
      low: c - 2,
      close: c,
      volume: 500,
      isClosed: true,
    }));
    const atr = computeATR(candles, 14);
    expect(atr[14]).not.toBeNull();
    expect(atr[14]!).toBeGreaterThan(3);
  });

  it('prevents look-ahead bias in swing pivot detection on unclosed confirmation bars', () => {
    const base = Array.from({ length: 12 }, (_, i) => ({
      time: 1700000000 + i * 300,
      open: 100,
      high: i === 5 ? 125 : 105,
      low: 95,
      close: 102,
      volume: 100,
      isClosed: i < 10, // bar 10 (5 + 5) is NOT closed yet
    }));
    const pivots = detectCausalSwings(base, 5);
    expect(pivots.length).toBe(0);

    base[10].isClosed = true;
    const confirmedPivots = detectCausalSwings(base, 5);
    expect(confirmedPivots.length).toBe(1);
    expect(confirmedPivots[0].type).toBe('HIGH');
    expect(confirmedPivots[0].confirmedAtIndex).toBe(10);
  });
});
