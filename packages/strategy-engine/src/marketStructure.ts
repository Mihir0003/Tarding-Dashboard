import {
  Candle,
  ChartOverlayLevel,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import { PivotPoint } from './indicators.js';

export const TIMEFRAME_SECONDS_MAP: Record<Timeframe, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
  '1M': 2592000,
};

export function getDefaultHigherTimeframe(ltf: Timeframe): Timeframe {
  switch (ltf) {
    case '1m':
      return '15m';
    case '3m':
      return '30m';
    case '5m':
      return '1h';
    case '15m':
    case '30m':
      return '4h';
    case '1h':
    case '2h':
      return '1d';
    case '4h':
    case '1d':
    case '1w':
      return '1w';
    case '1M':
      return '1M';
  }
}

/**
 * Aggregates closed lower-timeframe candles into target higher-timeframe OHLC buckets.
 * Preserves volume only if all contributing bars have valid non-null volume.
 */
export function aggregateCandles(
  candles: Candle[],
  targetTimeframe: Timeframe,
): Candle[] {
  const closed = candles.filter((c) => c.isClosed);
  if (closed.length === 0) return [];

  const bucketSec = TIMEFRAME_SECONDS_MAP[targetTimeframe];
  const buckets = new Map<number, Candle[]>();

  for (const c of closed) {
    // Align intraday buckets to IST (+19800s) midnight boundaries
    const istSec = c.time + 19800;
    const bucketStartIst = Math.floor(istSec / bucketSec) * bucketSec;
    const bucketStartUtc = bucketStartIst - 19800;
    const list = buckets.get(bucketStartUtc) ?? [];
    list.push(c);
    buckets.set(bucketStartUtc, list);
  }

  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const aggregated: Candle[] = [];

  for (let idx = 0; idx < keys.length; idx++) {
    const start = keys[idx];
    const group = buckets.get(start)!;
    const open = group[0].open;
    const close = group[group.length - 1].close;
    let high = -Infinity;
    let low = Infinity;
    let volSum = 0;
    let allVolValid = true;

    for (const bar of group) {
      if (bar.high > high) high = bar.high;
      if (bar.low < low) low = bar.low;
      if (bar.volume === null || bar.volume < 0) {
        allVolValid = false;
      } else {
        volSum += bar.volume;
      }
    }

    // Only strictly closed if a newer bucket exists or the last bar reaches bucket end
    const bucketEnd = start + bucketSec;
    const lastBarTime = group[group.length - 1].time;
    const isClosed = idx < keys.length - 1 || lastBarTime >= bucketEnd - 300;

    aggregated.push({
      time: start,
      open,
      high,
      low,
      close,
      volume: allVolValid ? volSum : null,
      isClosed,
    });
  }

  return aggregated;
}

export interface LiquiditySweepEvent {
  barIndex: number;
  time: number;
  bias: 'BULLISH' | 'BEARISH';
  sweptLevel: number;
  closePrice: number;
}

/**
 * Causal liquidity sweep detection against confirmed swing highs/lows.
 */
export function detectLiquiditySweeps(
  candles: Candle[],
  confirmedPivots: PivotPoint[],
): LiquiditySweepEvent[] {
  const sweeps: LiquiditySweepEvent[] = [];
  if (candles.length === 0 || confirmedPivots.length === 0) return sweeps;

  const consumedPivotTimes = new Set<number>();

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    if (!bar.isClosed) continue;

    for (const pivot of confirmedPivots) {
      if (pivot.confirmedAtIndex >= i) continue; // Strictly causal
      if (consumedPivotTimes.has(pivot.time)) continue;

      if (pivot.type === 'LOW' && bar.low < pivot.price && bar.close > pivot.price) {
        sweeps.push({
          barIndex: i,
          time: bar.time,
          bias: 'BULLISH',
          sweptLevel: pivot.price,
          closePrice: bar.close,
        });
        consumedPivotTimes.add(pivot.time);
      } else if (pivot.type === 'HIGH' && bar.high > pivot.price && bar.close < pivot.price) {
        sweeps.push({
          barIndex: i,
          time: bar.time,
          bias: 'BEARISH',
          sweptLevel: pivot.price,
          closePrice: bar.close,
        });
        consumedPivotTimes.add(pivot.time);
      }
    }
  }

  return sweeps;
}

export interface OrderBlockZone {
  id: string;
  barIndex: number;
  time: number;
  bias: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  isBreaker: boolean;
  breakerTime?: number;
}

export interface CisdEvent {
  barIndex: number;
  time: number;
  bias: 'BULLISH' | 'BEARISH';
  triggerPrice: number;
}

export interface FvgZone {
  id: string;
  time: number;
  endTime: number;
  bias: 'BULLISH' | 'BEARISH';
  low: number;
  high: number;
  isInverse: boolean;
  inverseTime?: number;
}

export interface MarketStructureAnalysis {
  sweeps: LiquiditySweepEvent[];
  cisds: CisdEvent[];
  orderBlocks: OrderBlockZone[];
  breakerBlocks: OrderBlockZone[];
  fvgs: FvgZone[];
  ifvgs: FvgZone[];
  atrDisplacementMet: boolean;
  overlays: ChartOverlayLevel[];
}

export function analyzeMarketStructure(params: {
  candles: Candle[];
  pivots: PivotPoint[];
  atrSeries: (number | null)[];
  minDisplacementAtr?: number;
}): MarketStructureAnalysis {
  const { candles, pivots, atrSeries, minDisplacementAtr = 0.5 } = params;
  const sweeps = detectLiquiditySweeps(candles, pivots);
  const orderBlocks: OrderBlockZone[] = [];
  const cisds: CisdEvent[] = [];
  const allFvgs: FvgZone[] = [];
  let atrDisplacementMet = false;

  for (let i = 2; i < candles.length; i++) {
    const bar = candles[i];
    if (!bar.isClosed) continue;

    const atr = atrSeries[i] ?? atrSeries[i - 1];
    const body = Math.abs(bar.close - bar.open);
    const hasDisplacement = atr !== null && atr > 0 && body >= atr * minDisplacementAtr;

    if (hasDisplacement) {
      if (i >= candles.length - 5) atrDisplacementMet = true;
      const bullDisp = bar.close > bar.open;
      const prev = candles[i - 1];

      // Order block: opposite-colored candle immediately preceding displacement
      if (bullDisp && prev.close < prev.open) {
        orderBlocks.push({
          id: `ob-bull-${prev.time}`,
          barIndex: i - 1,
          time: prev.time,
          bias: 'BULLISH',
          high: prev.high,
          low: prev.low,
          isBreaker: false,
        });
      } else if (!bullDisp && prev.close > prev.open) {
        orderBlocks.push({
          id: `ob-bear-${prev.time}`,
          barIndex: i - 1,
          time: prev.time,
          bias: 'BEARISH',
          high: prev.high,
          low: prev.low,
          isBreaker: false,
        });
      }

      // CISD: closed displacement across preceding opposite candle open
      if (bullDisp && prev.close < prev.open && bar.close > prev.open) {
        cisds.push({
          barIndex: i,
          time: bar.time,
          bias: 'BULLISH',
          triggerPrice: prev.open,
        });
      } else if (!bullDisp && prev.close > prev.open && bar.close < prev.open) {
        cisds.push({
          barIndex: i,
          time: bar.time,
          bias: 'BEARISH',
          triggerPrice: prev.open,
        });
      }
    }

    // Detect causal 3-bar FVG
    const c0 = candles[i - 2];
    if (bar.low > c0.high) {
      allFvgs.push({
        id: `fvg-bull-${bar.time}`,
        time: c0.time,
        endTime: bar.time,
        bias: 'BULLISH',
        low: c0.high,
        high: bar.low,
        isInverse: false,
      });
    } else if (bar.high < c0.low) {
      allFvgs.push({
        id: `fvg-bear-${bar.time}`,
        time: c0.time,
        endTime: bar.time,
        bias: 'BEARISH',
        low: bar.high,
        high: c0.low,
        isInverse: false,
      });
    }

    // Flip mitigated Order Blocks into Breaker Blocks on closed break
    for (const ob of orderBlocks) {
      if (ob.isBreaker || ob.barIndex >= i - 1) continue;
      if (ob.bias === 'BULLISH' && bar.close < ob.low) {
        ob.isBreaker = true;
        ob.breakerTime = bar.time;
      } else if (ob.bias === 'BEARISH' && bar.close > ob.high) {
        ob.isBreaker = true;
        ob.breakerTime = bar.time;
      }
    }

    // Flip mitigated FVGs into Inverse FVGs (IFVG) on closed break
    for (const fvg of allFvgs) {
      if (fvg.isInverse || fvg.endTime >= bar.time) continue;
      if (fvg.bias === 'BULLISH' && bar.close < fvg.low) {
        fvg.isInverse = true;
        fvg.inverseTime = bar.time;
      } else if (fvg.bias === 'BEARISH' && bar.close > fvg.high) {
        fvg.isInverse = true;
        fvg.inverseTime = bar.time;
      }
    }
  }

  const activeOBs = orderBlocks.filter((o) => !o.isBreaker);
  const breakerBlocks = orderBlocks.filter((o) => o.isBreaker);
  const fvgs = allFvgs.filter((f) => !f.isInverse);
  const ifvgs = allFvgs.filter((f) => f.isInverse);

  const overlays: ChartOverlayLevel[] = [];

  for (const s of sweeps.slice(-4)) {
    overlays.push({
      id: `sweep-${s.bias}-${s.time}`,
      kind: 'LIQUIDITY_SWEEP',
      label: `${s.bias === 'BULLISH' ? 'Bull' : 'Bear'} Sweep ${s.sweptLevel.toFixed(1)}`,
      price: s.sweptLevel,
      startTime: s.time,
      bias: s.bias,
      isConfirmed: true,
    });
  }

  for (const c of cisds.slice(-3)) {
    overlays.push({
      id: `cisd-${c.bias}-${c.time}`,
      kind: 'CISD',
      label: `${c.bias === 'BULLISH' ? 'Bull' : 'Bear'} CISD ${c.triggerPrice.toFixed(1)}`,
      price: c.triggerPrice,
      startTime: c.time,
      bias: c.bias,
      isConfirmed: true,
    });
  }

  for (const ob of activeOBs.slice(-3)) {
    overlays.push({
      id: ob.id,
      kind: 'ORDER_BLOCK',
      label: `${ob.bias === 'BULLISH' ? 'Bull' : 'Bear'} OB ${((ob.high + ob.low) / 2).toFixed(1)}`,
      price: Number(((ob.high + ob.low) / 2).toFixed(2)),
      priceLow: ob.low,
      priceHigh: ob.high,
      startTime: ob.time,
      bias: ob.bias,
      isConfirmed: true,
    });
  }

  for (const brk of breakerBlocks.slice(-3)) {
    overlays.push({
      id: `brk-${brk.id}`,
      kind: 'BREAKER_BLOCK',
      label: `${brk.bias === 'BULLISH' ? 'Bear' : 'Bull'} Breaker ${((brk.high + brk.low) / 2).toFixed(1)}`,
      price: Number(((brk.high + brk.low) / 2).toFixed(2)),
      priceLow: brk.low,
      priceHigh: brk.high,
      startTime: brk.breakerTime ?? brk.time,
      bias: brk.bias === 'BULLISH' ? 'BEARISH' : 'BULLISH',
      isConfirmed: true,
    });
  }

  for (const f of fvgs.slice(-4)) {
    overlays.push({
      id: f.id,
      kind: 'FVG',
      label: `${f.bias === 'BULLISH' ? 'Bull' : 'Bear'} FVG ${f.low.toFixed(1)}-${f.high.toFixed(1)}`,
      price: Number(((f.low + f.high) / 2).toFixed(2)),
      priceLow: f.low,
      priceHigh: f.high,
      startTime: f.time,
      endTime: f.endTime,
      bias: f.bias,
      isConfirmed: true,
    });
  }

  for (const inf of ifvgs.slice(-3)) {
    overlays.push({
      id: `ifvg-${inf.id}`,
      kind: 'IFVG',
      label: `IFVG ${inf.low.toFixed(1)}-${inf.high.toFixed(1)}`,
      price: Number(((inf.low + inf.high) / 2).toFixed(2)),
      priceLow: inf.low,
      priceHigh: inf.high,
      startTime: inf.inverseTime ?? inf.endTime,
      bias: inf.bias === 'BULLISH' ? 'BEARISH' : 'BULLISH',
      isConfirmed: true,
    });
  }

  return {
    sweeps,
    cisds,
    orderBlocks: activeOBs,
    breakerBlocks,
    fvgs,
    ifvgs,
    atrDisplacementMet,
    overlays,
  };
}

export interface EntryLifecycleConfig {
  direction: 'UP' | 'DOWN';
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  createdBarIndex: number;
  maxBarsToFill: number;
  moveToBreakevenAfterTarget1: boolean;
}

export interface EntryLifecycleOutcome {
  state: 'PENDING_LIMIT' | 'FILLED' | 'INVALIDATED' | 'EXPIRED';
  filledAtBarIndex: number | null;
  activeStopLoss: number;
  breakevenMoved: boolean;
  exitPrice: number | null;
  exitReason: 'TARGET_1' | 'TARGET_2' | 'STOP_LOSS' | 'BREAKEVEN' | 'INVALIDATED' | 'EXPIRED' | null;
}

/**
 * Simulates causal entry lifecycle on subsequent closed candles:
 * PENDING_LIMIT -> FILLED / INVALIDATED / EXPIRED -> Target / SL / Break-Even.
 */
export function evaluateEntryLifecycle(
  candles: Candle[],
  cfg: EntryLifecycleConfig,
): EntryLifecycleOutcome {
  let state: EntryLifecycleOutcome['state'] = 'PENDING_LIMIT';
  let filledAtBarIndex: number | null = null;
  let activeStopLoss = cfg.stopLoss;
  let breakevenMoved = false;

  for (let i = cfg.createdBarIndex + 1; i < candles.length; i++) {
    const bar = candles[i];
    if (!bar.isClosed) continue;

    if (state === 'PENDING_LIMIT') {
      // Check structural invalidation before fill
      if (
        (cfg.direction === 'UP' && bar.close <= cfg.stopLoss) ||
        (cfg.direction === 'DOWN' && bar.close >= cfg.stopLoss)
      ) {
        return {
          state: 'INVALIDATED',
          filledAtBarIndex: null,
          activeStopLoss,
          breakevenMoved: false,
          exitPrice: null,
          exitReason: 'INVALIDATED',
        };
      }

      if (i - cfg.createdBarIndex > cfg.maxBarsToFill) {
        return {
          state: 'EXPIRED',
          filledAtBarIndex: null,
          activeStopLoss,
          breakevenMoved: false,
          exitPrice: null,
          exitReason: 'EXPIRED',
        };
      }

      const touchedEntry = bar.low <= cfg.entryPrice && bar.high >= cfg.entryPrice;
      if (touchedEntry) {
        state = 'FILLED';
        filledAtBarIndex = i;
      }
      continue;
    }

    if (state === 'FILLED') {
      if (cfg.direction === 'UP') {
        if (bar.low <= activeStopLoss) {
          return {
            state: 'FILLED',
            filledAtBarIndex,
            activeStopLoss,
            breakevenMoved,
            exitPrice: activeStopLoss,
            exitReason: breakevenMoved ? 'BREAKEVEN' : 'STOP_LOSS',
          };
        }
        if (bar.high >= cfg.target2) {
          return {
            state: 'FILLED',
            filledAtBarIndex,
            activeStopLoss,
            breakevenMoved,
            exitPrice: cfg.target2,
            exitReason: 'TARGET_2',
          };
        }
        if (bar.high >= cfg.target1 && !breakevenMoved && cfg.moveToBreakevenAfterTarget1) {
          activeStopLoss = cfg.entryPrice;
          breakevenMoved = true;
        }
      } else {
        if (bar.high >= activeStopLoss) {
          return {
            state: 'FILLED',
            filledAtBarIndex,
            activeStopLoss,
            breakevenMoved,
            exitPrice: activeStopLoss,
            exitReason: breakevenMoved ? 'BREAKEVEN' : 'STOP_LOSS',
          };
        }
        if (bar.low <= cfg.target2) {
          return {
            state: 'FILLED',
            filledAtBarIndex,
            activeStopLoss,
            breakevenMoved,
            exitPrice: cfg.target2,
            exitReason: 'TARGET_2',
          };
        }
        if (bar.low <= cfg.target1 && !breakevenMoved && cfg.moveToBreakevenAfterTarget1) {
          activeStopLoss = cfg.entryPrice;
          breakevenMoved = true;
        }
      }
    }
  }

  return {
    state,
    filledAtBarIndex,
    activeStopLoss,
    breakevenMoved,
    exitPrice: null,
    exitReason: null,
  };
}
