import { Candle, ChartOverlayLevel, MarketDirection } from '@liquidity-intelligence/shared-types';
import {
  analyzeMarketStructure,
  MarketStructureAnalysis,
} from './marketStructure.js';

export interface IndicatorSnapshot {
  ema9: (number | null)[];
  ema21: (number | null)[];
  ema50: (number | null)[];
  ema200: (number | null)[];
  sma20: (number | null)[];
  bollinger: {
    upper: (number | null)[];
    middle: (number | null)[];
    lower: (number | null)[];
  };
  supertrend: (number | null)[];
  vwap: (number | null)[];
  vwapAvailable: boolean;
  rsi14: (number | null)[];
  atr14: (number | null)[];
  macd: {
    macdLine: (number | null)[];
    signalLine: (number | null)[];
    histogram: (number | null)[];
  };
  adx14: (number | null)[];
  pdh: number | null;
  pdl: number | null;
  orbHigh: number | null;
  orbLow: number | null;
  overlays: ChartOverlayLevel[];
  structureBias: MarketDirection;
  structure: MarketStructureAnalysis;
}

export function computeEMA(values: number[], period: number): (number | null)[] {
  if (period <= 0 || values.length === 0) return values.map(() => null);
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) return result;

  const multiplier = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let prevEma = sum / period;
  result[period - 1] = Number(prevEma.toFixed(2));

  for (let i = period; i < values.length; i++) {
    prevEma = (values[i] - prevEma) * multiplier + prevEma;
    result[i] = Number(prevEma.toFixed(2));
  }
  return result;
}

export function computeSMA(values: number[], period: number): (number | null)[] {
  if (period <= 0 || values.length === 0) return values.map(() => null);
  const res: (number | null)[] = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) res[i] = Number((sum / period).toFixed(4));
  }
  return res;
}

export function computeBollingerBands(values: number[], period = 20, mult = 2) {
  const middle = computeSMA(values, period);
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const mid = middle[i];
    if (mid === null) continue;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      variance += (values[j] - mid) ** 2;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = Number((mid + mult * sd).toFixed(4));
    lower[i] = Number((mid - mult * sd).toFixed(4));
  }
  return { upper, middle, lower };
}

export function computeSupertrend(
  candles: Candle[],
  atrSeries: (number | null)[],
  multiplier = 3,
): (number | null)[] {
  const res: (number | null)[] = new Array(candles.length).fill(null);
  let prevTrend = 0;
  for (let i = 0; i < candles.length; i++) {
    const atr = atrSeries[i];
    if (atr === null) continue;
    const mid = (candles[i].high + candles[i].low) / 2;
    const upper = mid + multiplier * atr;
    const lower = mid - multiplier * atr;
    if (i === 0 || prevTrend === 0) {
      prevTrend = candles[i].close >= mid ? lower : upper;
    } else if (candles[i].close > prevTrend) {
      prevTrend = Math.max(lower, prevTrend <= candles[i].close ? prevTrend : lower);
    } else {
      prevTrend = Math.min(upper, prevTrend >= candles[i].close ? prevTrend : upper);
    }
    res[i] = Number(prevTrend.toFixed(4));
  }
  return res;
}

function getIstDateKey(epochSec: number): string {
  // IST is UTC+05:30 = +19800 seconds
  const istDate = new Date((epochSec + 19800) * 1000);
  return istDate.toISOString().slice(0, 10);
}

function getIstMinutesOfDay(epochSec: number): number {
  const istDate = new Date((epochSec + 19800) * 1000);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

/**
 * Computes session-anchored VWAP in Asia/Kolkata trading days.
 * Returns null values if candles lack valid positive volume data.
 */
export function computeVWAP(candles: Candle[]): {
  values: (number | null)[];
  available: boolean;
} {
  const hasValidVolume = candles.some((c) => c.volume !== null && c.volume > 0);
  if (!hasValidVolume) {
    return {
      values: candles.map(() => null),
      available: false,
    };
  }

  const values: (number | null)[] = [];
  let currentDay = '';
  let cumulativePv = 0;
  let cumulativeVol = 0;

  for (const c of candles) {
    const dayKey = getIstDateKey(c.time);
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      cumulativePv = 0;
      cumulativeVol = 0;
    }

    const vol = c.volume ?? 0;
    if (vol <= 0) {
      values.push(cumulativeVol > 0 ? Number((cumulativePv / cumulativeVol).toFixed(2)) : null);
      continue;
    }

    const typicalPrice = (c.high + c.low + c.close) / 3;
    cumulativePv += typicalPrice * vol;
    cumulativeVol += vol;
    values.push(cumulativeVol > 0 ? Number((cumulativePv / cumulativeVol).toFixed(2)) : null);
  }

  return { values, available: true };
}

export function computeRSI(closes: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] =
    avgLoss === 0 ? 100 : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(2));

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] =
      avgLoss === 0 ? 100 : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(2));
  }

  return result;
}

export function computeATR(candles: Candle[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length <= period) return result;

  const trueRanges: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      trueRanges.push(candles[i].high - candles[i].low);
    } else {
      const prevClose = candles[i - 1].close;
      const tr = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - prevClose),
        Math.abs(candles[i].low - prevClose),
      );
      trueRanges.push(tr);
    }
  }

  let atr =
    trueRanges.slice(1, period + 1).reduce((acc, v) => acc + v, 0) / period;
  result[period] = Number(atr.toFixed(2));

  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result[i] = Number(atr.toFixed(2));
  }
  return result;
}

export function computeMACD(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): {
  macdLine: (number | null)[];
  signalLine: (number | null)[];
  histogram: (number | null)[];
} {
  const fast = computeEMA(closes, fastPeriod);
  const slow = computeEMA(closes, slowPeriod);
  const macdLine: (number | null)[] = closes.map((_, i) =>
    fast[i] !== null && slow[i] !== null ? Number((fast[i]! - slow[i]!).toFixed(2)) : null,
  );

  const validStart = macdLine.findIndex((v) => v !== null);
  const signalLine: (number | null)[] = new Array(closes.length).fill(null);
  const histogram: (number | null)[] = new Array(closes.length).fill(null);

  if (validStart !== -1) {
    const macdValues = macdLine.slice(validStart).map((v) => v ?? 0);
    const sig = computeEMA(macdValues, signalPeriod);
    for (let i = 0; i < sig.length; i++) {
      const idx = validStart + i;
      signalLine[idx] = sig[i];
      if (macdLine[idx] !== null && sig[i] !== null) {
        histogram[idx] = Number((macdLine[idx]! - sig[i]!).toFixed(2));
      }
    }
  }

  return { macdLine, signalLine, histogram };
}

export function computeADX(candles: Candle[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length < period * 2 + 1) return result;

  const trList: number[] = [0];
  const plusDm: number[] = [0];
  const minusDm: number[] = [0];

  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;

    plusDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDm.push(downMove > upMove && downMove > 0 ? downMove : 0);
    trList.push(
      Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prev.close),
        Math.abs(curr.low - prev.close),
      ),
    );
  }

  let trSmooth = trList.slice(1, period + 1).reduce((a, b) => a + b, 0);
  let plusSmooth = plusDm.slice(1, period + 1).reduce((a, b) => a + b, 0);
  let minusSmooth = minusDm.slice(1, period + 1).reduce((a, b) => a + b, 0);

  const dxValues: number[] = [];
  for (let i = period; i < candles.length; i++) {
    if (i > period) {
      trSmooth = trSmooth - trSmooth / period + trList[i];
      plusSmooth = plusSmooth - plusSmooth / period + plusDm[i];
      minusSmooth = minusSmooth - minusSmooth / period + minusDm[i];
    }
    const plusDi = trSmooth > 0 ? (plusSmooth / trSmooth) * 100 : 0;
    const minusDi = trSmooth > 0 ? (minusSmooth / trSmooth) * 100 : 0;
    const diSum = plusDi + minusDi;
    const dx = diSum > 0 ? (Math.abs(plusDi - minusDi) / diSum) * 100 : 0;
    dxValues.push(dx);

    if (dxValues.length === period) {
      const adx = dxValues.reduce((a, b) => a + b, 0) / period;
      result[i] = Number(adx.toFixed(2));
    } else if (dxValues.length > period) {
      const prevAdx = result[i - 1] ?? dx;
      result[i] = Number((((prevAdx * (period - 1)) + dx) / period).toFixed(2));
    }
  }

  return result;
}

export function computePDHPDL(candles: Candle[]): {
  pdh: number | null;
  pdl: number | null;
  prevDayStartTime: number | null;
} {
  if (candles.length === 0) return { pdh: null, pdl: null, prevDayStartTime: null };

  const days = new Map<string, Candle[]>();
  for (const c of candles) {
    const key = getIstDateKey(c.time);
    const arr = days.get(key) ?? [];
    arr.push(c);
    days.set(key, arr);
  }

  const dayKeys = Array.from(days.keys()).sort();
  if (dayKeys.length < 2) {
    return { pdh: null, pdl: null, prevDayStartTime: null };
  }

  const prevDayCandles = days.get(dayKeys[dayKeys.length - 2]) ?? [];
  if (prevDayCandles.length === 0) {
    return { pdh: null, pdl: null, prevDayStartTime: null };
  }

  let pdh = -Infinity;
  let pdl = Infinity;
  for (const c of prevDayCandles) {
    if (c.high > pdh) pdh = c.high;
    if (c.low < pdl) pdl = c.low;
  }

  return {
    pdh: Number(pdh.toFixed(2)),
    pdl: Number(pdl.toFixed(2)),
    prevDayStartTime: prevDayCandles[0].time,
  };
}

export function computeORB(candles: Candle[], orbMinutes = 15): {
  orbHigh: number | null;
  orbLow: number | null;
  sessionStartTime: number | null;
} {
  if (candles.length === 0) return { orbHigh: null, orbLow: null, sessionStartTime: null };

  const latestDay = getIstDateKey(candles[candles.length - 1].time);
  const startMin = 9 * 60 + 15; // 09:15 IST
  const endMin = startMin + orbMinutes;

  const orbCandles = candles.filter((c) => {
    if (getIstDateKey(c.time) !== latestDay) return false;
    const min = getIstMinutesOfDay(c.time);
    return min >= startMin && min < endMin;
  });

  if (orbCandles.length === 0) {
    return { orbHigh: null, orbLow: null, sessionStartTime: null };
  }

  let orbHigh = -Infinity;
  let orbLow = Infinity;
  for (const c of orbCandles) {
    if (c.high > orbHigh) orbHigh = c.high;
    if (c.low < orbLow) orbLow = c.low;
  }

  return {
    orbHigh: Number(orbHigh.toFixed(2)),
    orbLow: Number(orbLow.toFixed(2)),
    sessionStartTime: orbCandles[0].time,
  };
}

export interface PivotPoint {
  index: number;
  confirmedAtIndex: number;
  time: number;
  price: number;
  type: 'HIGH' | 'LOW';
}

/**
 * Strictly causal pivot detection: pivot at bar `i` is only confirmed once
 * `i + swingLength` closed candles have completed.
 */
export function detectCausalSwings(candles: Candle[], swingLength = 5): PivotPoint[] {
  const pivots: PivotPoint[] = [];
  if (candles.length < swingLength * 2 + 1) return pivots;

  for (let i = swingLength; i < candles.length - swingLength; i++) {
    if (!candles[i + swingLength].isClosed) continue;

    let isHigh = true;
    let isLow = true;
    for (let j = i - swingLength; j <= i + swingLength; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isHigh = false;
      if (candles[j].low <= candles[i].low) isLow = false;
    }

    if (isHigh) {
      pivots.push({
        index: i,
        confirmedAtIndex: i + swingLength,
        time: candles[i].time,
        price: candles[i].high,
        type: 'HIGH',
      });
    }
    if (isLow) {
      pivots.push({
        index: i,
        confirmedAtIndex: i + swingLength,
        time: candles[i].time,
        price: candles[i].low,
        type: 'LOW',
      });
    }
  }

  return pivots;
}

export function computeIndicatorSnapshot(
  candles: Candle[],
  swingLength = 5,
  minDisplacementAtr = 0.5,
): IndicatorSnapshot {
  const closedCandles = candles.filter((c) => c.isClosed);
  const closes = closedCandles.map((c) => c.close);
  const ema9 = computeEMA(closes, 9);
  const ema21 = computeEMA(closes, 21);
  const ema50 = computeEMA(closes, 50);
  const ema200 = computeEMA(closes, 200);
  const sma20 = computeSMA(closes, 20);
  const bollinger = computeBollingerBands(closes, 20, 2);
  const vwapRes = computeVWAP(closedCandles);
  const rsi14 = computeRSI(closes, 14);
  const atr14 = computeATR(closedCandles, 14);
  const supertrend = computeSupertrend(closedCandles, atr14, 3);
  const macd = computeMACD(closes);
  const adx14 = computeADX(closedCandles, 14);
  const { pdh, pdl, prevDayStartTime } = computePDHPDL(closedCandles);
  const { orbHigh, orbLow, sessionStartTime } = computeORB(closedCandles, 15);
  const pivots = detectCausalSwings(closedCandles, swingLength);
  const structure = analyzeMarketStructure({
    candles: closedCandles,
    pivots,
    atrSeries: atr14,
    minDisplacementAtr,
  });

  const overlays: ChartOverlayLevel[] = [];

  for (const p of pivots.slice(-6)) {
    overlays.push({
      id: `pivot-${p.type.toLowerCase()}-${p.time}`,
      kind: p.type === 'HIGH' ? 'PIVOT_HIGH' : 'PIVOT_LOW',
      label: p.type === 'HIGH' ? `Swing High ${p.price.toFixed(1)}` : `Swing Low ${p.price.toFixed(1)}`,
      price: p.price,
      startTime: p.time,
      bias: p.type === 'HIGH' ? 'BEARISH' : 'BULLISH',
      isConfirmed: true,
    });
  }

  overlays.push(...structure.overlays);

  if (pdh !== null && prevDayStartTime !== null) {
    overlays.push({
      id: 'pdh',
      kind: 'PDH',
      label: `PDH ${pdh.toFixed(1)}`,
      price: pdh,
      startTime: prevDayStartTime,
      bias: 'NEUTRAL',
      isConfirmed: true,
    });
  }

  if (pdl !== null && prevDayStartTime !== null) {
    overlays.push({
      id: 'pdl',
      kind: 'PDL',
      label: `PDL ${pdl.toFixed(1)}`,
      price: pdl,
      startTime: prevDayStartTime,
      bias: 'NEUTRAL',
      isConfirmed: true,
    });
  }

  if (orbHigh !== null && sessionStartTime !== null) {
    overlays.push({
      id: 'orb-high',
      kind: 'ORB_HIGH',
      label: `ORB High ${orbHigh.toFixed(1)}`,
      price: orbHigh,
      startTime: sessionStartTime,
      bias: 'BULLISH',
      isConfirmed: true,
    });
  }

  if (orbLow !== null && sessionStartTime !== null) {
    overlays.push({
      id: 'orb-low',
      kind: 'ORB_LOW',
      label: `ORB Low ${orbLow.toFixed(1)}`,
      price: orbLow,
      startTime: sessionStartTime,
      bias: 'BEARISH',
      isConfirmed: true,
    });
  }

  const lastEma9 = ema9[ema9.length - 1];
  const lastEma21 = ema21[ema21.length - 1];
  const lastClose = closes[closes.length - 1];
  let structureBias: MarketDirection = 'UNCERTAIN';
  if (lastEma9 !== null && lastEma21 !== null && lastClose !== undefined) {
    if (lastClose > lastEma9 && lastEma9 > lastEma21) structureBias = 'UP';
    else if (lastClose < lastEma9 && lastEma9 < lastEma21) structureBias = 'DOWN';
  }

  return {
    ema9,
    ema21,
    ema50,
    ema200,
    sma20,
    bollinger,
    supertrend,
    vwap: vwapRes.values,
    vwapAvailable: vwapRes.available,
    rsi14,
    atr14,
    macd,
    adx14,
    pdh,
    pdl,
    orbHigh,
    orbLow,
    overlays: overlays.slice(-30),
    structureBias,
    structure,
  };
}
