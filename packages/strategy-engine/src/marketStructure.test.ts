import { describe, expect, it } from 'vitest';
import { Candle } from '@liquidity-intelligence/shared-types';
import { computeATR, detectCausalSwings } from './indicators.js';
import {
  aggregateCandles,
  analyzeMarketStructure,
  evaluateEntryLifecycle,
} from './marketStructure.js';

describe('Multi-Timeframe Aggregation & Market Structure Engine', () => {
  it('aggregates 5m closed candles into 15m buckets accurately without unclosed bars', () => {
    const start = Math.floor(Date.UTC(2026, 11, 14, 4, 0, 0) / 1000); // 09:30 IST
    const bars: Candle[] = [
      { time: start, open: 100, high: 105, low: 99, close: 103, volume: 10, isClosed: true },
      { time: start + 300, open: 103, high: 108, low: 102, close: 107, volume: 20, isClosed: true },
      { time: start + 600, open: 107, high: 112, low: 106, close: 110, volume: 30, isClosed: true },
      { time: start + 900, open: 110, high: 150, low: 90, close: 140, volume: 999, isClosed: false },
    ];
    const htf = aggregateCandles(bars, '15m');
    expect(htf.length).toBe(1);
    expect(htf[0].open).toBe(100);
    expect(htf[0].high).toBe(112);
    expect(htf[0].low).toBe(99);
    expect(htf[0].close).toBe(110);
    expect(htf[0].volume).toBe(60);
    expect(htf[0].isClosed).toBe(true);
  });

  it('detects causal liquidity sweep, CISD, OB, Breaker, FVG, and IFVG without look-ahead bias', () => {
    // Build deterministic price sequence with swing low, sweep+reclaim, displacement, FVG, and break
    const baseTime = 1700000000;
    const raw: Array<[number, number, number, number]> = [
      [110, 112, 108, 109],
      [109, 110, 106, 107],
      [107, 108, 100, 102], // bar 2: swing low at 100
      [102, 106, 101, 105],
      [105, 109, 104, 108], // bar 4 confirms swing low 100 (with swingLength=2)
      [108, 111, 107, 110],
      [110, 112, 109, 110],
      [103, 104, 98, 102],  // bar 7: bearish candle sweeping below 100 (low 98) and closing 102 > 100 -> Bullish Sweep!
      [102, 115, 101, 114], // bar 8: strong bullish displacement above bar 7 high & open -> CISD + Bullish OB at bar 7 + FVG (bar 6 high 112 vs bar 8? tweak below)
      [114, 122, 113, 121], // bar 9: low 113 > bar 7 high 104 -> Bullish FVG [104, 113]
      [121, 122, 95, 96],   // bar 10: sharp drop closing 96 < OB low 98 and < FVG low 104 -> Breaker + IFVG
    ];
    const candles: Candle[] = raw.map(([o, h, l, c], i) => ({
      time: baseTime + i * 300,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: 100,
      isClosed: true,
    }));

    const pivots = detectCausalSwings(candles, 2);
    const atr = computeATR(candles, 3);
    const analysis = analyzeMarketStructure({
      candles,
      pivots,
      atrSeries: atr,
      minDisplacementAtr: 0.4,
    });

    expect(analysis.sweeps.some((s) => s.bias === 'BULLISH' && s.sweptLevel === 100)).toBe(true);
    expect(analysis.cisds.some((c) => c.bias === 'BULLISH')).toBe(true);
    expect(analysis.breakerBlocks.length).toBeGreaterThanOrEqual(1);
    expect(analysis.ifvgs.length).toBeGreaterThanOrEqual(1);

    // Causal check: prefix up to bar 9 must match prefix detections identically without seeing bar 10
    const prefix = candles.slice(0, 10);
    const prefixAnalysis = analyzeMarketStructure({
      candles: prefix,
      pivots: detectCausalSwings(prefix, 2),
      atrSeries: computeATR(prefix, 3),
      minDisplacementAtr: 0.4,
    });
    expect(analysis.ifvgs.length).toBeGreaterThan(prefixAnalysis.ifvgs.length);
    expect(prefixAnalysis.sweeps).toEqual(
      analysis.sweeps.filter((s) => s.barIndex < 10),
    );
    expect(prefixAnalysis.cisds).toEqual(
      analysis.cisds.filter((c) => c.barIndex < 10),
    );
  });

  it('transitions entry lifecycle through PENDING_LIMIT, FILLED, BREAKEVEN, INVALIDATED, and EXPIRED', () => {
    const base = 1700000000;
    const mk = (i: number, o: number, h: number, l: number, c: number): Candle => ({
      time: base + i * 300,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: 100,
      isClosed: true,
    });

    // Scenario 1: fills at 100, touches Target 1 (110) -> moves SL to breakeven -> returns to 100 -> exits BREAKEVEN
    const beCandles = [
      mk(0, 102, 104, 101, 103),
      mk(1, 103, 103, 99, 101),  // touches 100 -> FILLED
      mk(2, 101, 111, 100.5, 109), // hits T1 (110) -> SL moves to 100
      mk(3, 109, 109, 99.5, 102),  // touches BE stop 100 -> BREAKEVEN exit
    ];
    const beRes = evaluateEntryLifecycle(beCandles, {
      direction: 'UP',
      entryPrice: 100,
      stopLoss: 94,
      target1: 110,
      target2: 120,
      createdBarIndex: 0,
      maxBarsToFill: 5,
      moveToBreakevenAfterTarget1: true,
    });
    expect(beRes.state).toBe('FILLED');
    expect(beRes.breakevenMoved).toBe(true);
    expect(beRes.exitReason).toBe('BREAKEVEN');

    // Scenario 2: invalidated before fill
    const invCandles = [mk(0, 102, 104, 101, 103), mk(1, 103, 103, 93, 93.5)];
    const invRes = evaluateEntryLifecycle(invCandles, {
      direction: 'UP',
      entryPrice: 100,
      stopLoss: 94,
      target1: 110,
      target2: 120,
      createdBarIndex: 0,
      maxBarsToFill: 5,
      moveToBreakevenAfterTarget1: true,
    });
    expect(invRes.state).toBe('INVALIDATED');

    // Scenario 3: expired after maxBarsToFill without fill
    const expCandles = [
      mk(0, 105, 106, 104, 105),
      mk(1, 105, 107, 104, 106),
      mk(2, 106, 108, 105, 107),
    ];
    const expRes = evaluateEntryLifecycle(expCandles, {
      direction: 'UP',
      entryPrice: 100,
      stopLoss: 94,
      target1: 110,
      target2: 120,
      createdBarIndex: 0,
      maxBarsToFill: 1,
      moveToBreakevenAfterTarget1: true,
    });
    expect(expRes.state).toBe('EXPIRED');
  });
});
