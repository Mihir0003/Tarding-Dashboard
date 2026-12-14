import {
  Candle,
  DataFreshnessStatus,
  GlobalInstrument,
  GlobalSignalAnalysis,
  GlobalSignalState,
  MarketSessionPhase,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import { computeIndicatorSnapshot } from './indicators.js';

export function aggregateCandlesToTimeframe(
  candles: Candle[],
  targetSeconds: number,
): Candle[] {
  if (candles.length === 0 || targetSeconds <= 0) return candles;
  const buckets = new Map<number, Candle>();

  const sorted = [...candles].sort((a, b) => a.time - b.time);
  for (const c of sorted) {
    const bucketTime = Math.floor(c.time / targetSeconds) * targetSeconds;
    const prev = buckets.get(bucketTime);
    if (!prev) {
      buckets.set(bucketTime, { ...c, time: bucketTime });
    } else {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: prev.open,
        high: Math.max(prev.high, c.high),
        low: Math.min(prev.low, c.low),
        close: c.close,
        volume:
          prev.volume !== null || c.volume !== null
            ? (prev.volume ?? 0) + (c.volume ?? 0)
            : null,
        isClosed: c.isClosed,
      });
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function analyseGlobalInstrument(params: {
  instrument: GlobalInstrument;
  timeframe: Timeframe;
  higherTimeframe: Timeframe;
  candles: Candle[];
  htfCandles: Candle[];
  providerName: string;
  freshness: DataFreshnessStatus;
  marketSession: MarketSessionPhase;
}): GlobalSignalAnalysis {
  const {
    instrument,
    timeframe,
    higherTimeframe,
    candles,
    htfCandles,
    providerName,
    freshness,
    marketSession,
  } = params;

  const isUnavailable =
    freshness === 'STALE' ||
    freshness === 'DATA_UNAVAILABLE' ||
    freshness === 'DISCONNECTED' ||
    freshness === 'AUTHENTICATION_REQUIRED' ||
    candles.length < 30;

  if (isUnavailable) {
    return {
      instrumentId: instrument.id,
      symbol: instrument.symbol,
      exchange: instrument.exchange,
      assetClass: instrument.assetClass,
      currency: instrument.currency,
      currentPrice: candles[candles.length - 1]?.close ?? null,
      state: 'NO_TRADE',
      direction: 'UNCERTAIN',
      higherTimeframe,
      higherTimeframeBias: 'UNCERTAIN',
      lowerTimeframeConfirmation: false,
      entryCondition: 'No setup until live or fresh historical candles are available.',
      stopLossLevel: null,
      targetLevels: [],
      riskRewardRatio: null,
      supportingIndicators: [],
      conflictingIndicators: [
        `Data status is ${freshness} (${candles.length} closed candles available; minimum 30 required).`,
      ],
      invalidationCondition: 'Data provider unavailable or stale.',
      setupLifecycle: 'NO_SETUP',
      dataSource: providerName,
      freshness,
      marketSession,
      holdingGuidance: 'Stand aside until connected provider delivers fresh closed bars.',
      isAnalysisOnly: instrument.supportsBrokerExecution.length === 0,
      overlays: [],
    };
  }

  const closedLtf = candles.filter((c) => c.isClosed);
  const closedHtf = htfCandles.filter((c) => c.isClosed);
  const last = closedLtf[closedLtf.length - 1] ?? candles[candles.length - 1];
  const snapLtf = computeIndicatorSnapshot(closedLtf.length >= 25 ? closedLtf : candles, 5);
  const snapHtf =
    closedHtf.length >= 15 ? computeIndicatorSnapshot(closedHtf, 3) : null;

  const idx = snapLtf.ema9.length - 1;
  const ema9 = snapLtf.ema9[idx];
  const ema21 = snapLtf.ema21[idx];
  const rsi = snapLtf.rsi14[idx];
  const atr = snapLtf.atr14[idx] ?? Math.max(last.high - last.low, instrument.tickSize * 10);

  const htfIdx = snapHtf ? snapHtf.ema9.length - 1 : -1;
  const htfBias: 'UP' | 'DOWN' | 'UNCERTAIN' =
    snapHtf && htfIdx >= 0 && snapHtf.ema9[htfIdx] !== null && snapHtf.ema21[htfIdx] !== null
      ? (snapHtf.ema9[htfIdx] as number) > (snapHtf.ema21[htfIdx] as number)
        ? 'UP'
        : 'DOWN'
      : snapLtf.structureBias;

  const ltfBull = ema9 !== null && ema21 !== null && ema9 > ema21 && last.close > ema9;
  const ltfBear = ema9 !== null && ema21 !== null && ema9 < ema21 && last.close < ema9;

  const supporting: string[] = [];
  const conflicting: string[] = [];

  if (ltfBull) supporting.push(`${timeframe} EMA9 > EMA21 with close above EMA9.`);
  if (ltfBear) supporting.push(`${timeframe} EMA9 < EMA21 with close below EMA9.`);
  if (rsi !== null) supporting.push(`RSI(14) = ${rsi.toFixed(1)}`);
  if (!instrument.hasReliableVolume || !snapLtf.vwapAvailable) {
    conflicting.push('VWAP excluded: instrument lacks reliable centralized traded volume.');
  } else {
    supporting.push('Session VWAP computed from positive exchange volume.');
  }

  let direction: 'UP' | 'DOWN' | 'UNCERTAIN' = 'UNCERTAIN';
  let state: GlobalSignalState = 'WAIT';
  let lifecycle: GlobalSignalAnalysis['setupLifecycle'] = 'NO_SETUP';
  let stopLoss: number | null = null;
  let targets: number[] = [];

  if (ltfBull && htfBias === 'UP') {
    direction = 'UP';
    state = instrument.supportsOptions ? 'BUY_CE' : 'LONG_SETUP';
    lifecycle = 'CONFIRMED';
    stopLoss = Number((last.close - atr * 1.5).toFixed(instrument.tickSize < 0.01 ? 4 : 2));
    targets = [
      Number((last.close + atr * 2.25).toFixed(instrument.tickSize < 0.01 ? 4 : 2)),
      Number((last.close + atr * 3.75).toFixed(instrument.tickSize < 0.01 ? 4 : 2)),
    ];
  } else if (ltfBear && htfBias === 'DOWN') {
    direction = 'DOWN';
    state = instrument.supportsOptions ? 'BUY_PE' : 'SHORT_SETUP';
    lifecycle = 'CONFIRMED';
    stopLoss = Number((last.close + atr * 1.5).toFixed(instrument.tickSize < 0.01 ? 4 : 2));
    targets = [
      Number((last.close - atr * 2.25).toFixed(instrument.tickSize < 0.01 ? 4 : 2)),
      Number((last.close - atr * 3.75).toFixed(instrument.tickSize < 0.01 ? 4 : 2)),
    ];
  } else {
    conflicting.push(
      `Timeframe alignment incomplete: HTF (${higherTimeframe})=${htfBias}, LTF (${timeframe})=${ltfBull ? 'UP' : ltfBear ? 'DOWN' : 'NEUTRAL'}.`,
    );
    if (ltfBull) state = 'BULLISH';
    else if (ltfBear) state = 'BEARISH';
    else state = 'WAIT';
    lifecycle = ltfBull || ltfBear ? 'POTENTIAL' : 'NO_SETUP';
  }

  if (marketSession === 'CLOSED' || marketSession === 'HOLIDAY') {
    conflicting.push(`Market session is ${marketSession}; analysis uses latest historical close.`);
    if (state === 'LONG_SETUP' || state === 'SHORT_SETUP' || state === 'BUY_CE' || state === 'BUY_PE') {
      lifecycle = 'PENDING';
    }
  }

  return {
    instrumentId: instrument.id,
    symbol: instrument.symbol,
    exchange: instrument.exchange,
    assetClass: instrument.assetClass,
    currency: instrument.currency,
    currentPrice: last.close,
    state,
    direction,
    higherTimeframe,
    higherTimeframeBias: htfBias,
    lowerTimeframeConfirmation: ltfBull || ltfBear,
    entryCondition:
      lifecycle === 'CONFIRMED'
        ? `Closed ${timeframe} bar aligns with ${higherTimeframe} trend near ${last.close} ${instrument.currency}.`
        : `Wait for confirmed closed-bar ${higherTimeframe}/${timeframe} structure alignment.`,
    stopLossLevel: stopLoss,
    targetLevels: targets,
    riskRewardRatio: stopLoss !== null ? 1.5 : null,
    supportingIndicators: supporting,
    conflictingIndicators: conflicting,
    invalidationCondition:
      stopLoss !== null
        ? `Invalidated on closed ${timeframe} breach past ${stopLoss} ${instrument.currency}.`
        : 'No active trade setup.',
    setupLifecycle: lifecycle,
    dataSource: providerName,
    freshness,
    marketSession,
    holdingGuidance:
      marketSession === 'OPEN'
        ? 'Rule-based: hold while structure respects invalidation level on closed candles.'
        : 'Market currently inactive; treat as conditional watch level for next open.',
    isAnalysisOnly: instrument.supportsBrokerExecution.length === 0,
    overlays: snapLtf.overlays,
  };
}
