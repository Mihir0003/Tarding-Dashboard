import {
  Candle,
  CapitalRiskSettings,
  DataFreshnessStatus,
  ExtractedInstruction,
  IndexSymbol,
  MarketDirection,
  OptionChainSnapshot,
  SignalState,
  StrategyMode,
  Timeframe,
  TradingSignal,
} from '@liquidity-intelligence/shared-types';
import { computeIndicatorSnapshot } from './indicators.js';
import { selectBestOptionContract } from './optionChainAnalyzer.js';
import { getPineStrategyRequirements } from './pineGuards.js';

export interface SignalGenerationInput {
  index: IndexSymbol;
  timeframe: Timeframe;
  strategyMode: StrategyMode;
  candles: Candle[];
  htfCandles?: Candle[];
  dataFreshness: DataFreshnessStatus;
  optionChain: OptionChainSnapshot | null;
  riskSettings: CapitalRiskSettings;
  brokerFundsInr?: number;
  latestStreamInstruction?: ExtractedInstruction | null;
  hasLiquidityHunterSource?: boolean;
  hasHtfSweepCisdSource?: boolean;
  indiaVix?: number | null;
  nowUtc?: string;
}

export function generateTradingSignal(input: SignalGenerationInput): TradingSignal {
  const nowUtc = input.nowUtc ?? new Date().toISOString();
  const exchange = input.index === 'SENSEX' ? 'BSE' : 'NSE';
  const signalId = `sig-${input.index.replace(/\s+/g, '')}-${input.timeframe}-${Date.now()}`;
  const expiryUtc = new Date(Date.parse(nowUtc) + 15 * 60 * 1000).toISOString();
  const pineReqs = getPineStrategyRequirements({
    hasLiquidityHunterSource: input.hasLiquidityHunterSource,
    hasHtfSweepCisdSource: input.hasHtfSweepCisdSource,
  });

  // Strict guard for unprovided Pine Script source files
  if (
    input.strategyMode === 'technical_liquidity_hunter' &&
    pineReqs.liquidity_hunter.status === 'PENDING_PINE_SOURCE'
  ) {
    return {
      signalId,
      index: input.index,
      exchange,
      state: 'NO_TRADE',
      marketDirection: 'UNCERTAIN',
      higherTimeframeBias: 'UNCERTAIN',
      signalTimeframe: input.timeframe,
      timestampUtc: nowUtc,
      strategySource: input.strategyMode,
      confirmationStatus: 'UNAVAILABLE',
      entryCondition: 'Waiting for original Pine Script source file.',
      entryZone: null,
      stopLoss: null,
      target1: null,
      target2: null,
      target3: null,
      riskRewardRatio: null,
      invalidationConditions: [pineReqs.liquidity_hunter.message],
      signalExpiryUtc: expiryUtc,
      supportingEvidence: [],
      conflictingEvidence: [pineReqs.liquidity_hunter.message],
      confluenceScore: {
        score: 0,
        maxScore: 100,
        label: 'RULE_BASED_CONFLUENCE_NOT_PROBABILITY',
      },
      dataFreshness: input.dataFreshness,
      suggestedMonitoringTimeframe: input.timeframe,
      conditionalHoldingGuidance:
        'No trade: original Liquidity Hunter Pine Script source has not been provided yet.',
      pineSourceStatus: 'PENDING_PINE_SOURCE',
      blockedReason: pineReqs.liquidity_hunter.message,
    };
  }

  if (
    input.strategyMode === 'technical_htf_cisd' &&
    pineReqs.htf_sweep_cisd.status === 'PENDING_PINE_SOURCE'
  ) {
    return {
      signalId,
      index: input.index,
      exchange,
      state: 'NO_TRADE',
      marketDirection: 'UNCERTAIN',
      higherTimeframeBias: 'UNCERTAIN',
      signalTimeframe: input.timeframe,
      timestampUtc: nowUtc,
      strategySource: input.strategyMode,
      confirmationStatus: 'UNAVAILABLE',
      entryCondition: 'Waiting for original Pine Script source file.',
      entryZone: null,
      stopLoss: null,
      target1: null,
      target2: null,
      target3: null,
      riskRewardRatio: null,
      invalidationConditions: [pineReqs.htf_sweep_cisd.message],
      signalExpiryUtc: expiryUtc,
      supportingEvidence: [],
      conflictingEvidence: [pineReqs.htf_sweep_cisd.message],
      confluenceScore: {
        score: 0,
        maxScore: 100,
        label: 'RULE_BASED_CONFLUENCE_NOT_PROBABILITY',
      },
      dataFreshness: input.dataFreshness,
      suggestedMonitoringTimeframe: input.timeframe,
      conditionalHoldingGuidance:
        'No trade: original HTF Sweep CISD Pine Script source has not been provided yet.',
      pineSourceStatus: 'PENDING_PINE_SOURCE',
      blockedReason: pineReqs.htf_sweep_cisd.message,
    };
  }

  // Block stale data
  if (input.dataFreshness === 'STALE' || input.candles.length < 30) {
    return {
      signalId,
      index: input.index,
      exchange,
      state: 'NO_TRADE',
      marketDirection: 'UNCERTAIN',
      higherTimeframeBias: 'UNCERTAIN',
      signalTimeframe: input.timeframe,
      timestampUtc: nowUtc,
      strategySource: input.strategyMode,
      confirmationStatus: 'INVALIDATED',
      entryCondition: 'Fresh closed-candle market data required.',
      entryZone: null,
      stopLoss: null,
      target1: null,
      target2: null,
      target3: null,
      riskRewardRatio: null,
      invalidationConditions: ['Market data is STALE or insufficient candle history.'],
      signalExpiryUtc: expiryUtc,
      supportingEvidence: [],
      conflictingEvidence: ['Data freshness check failed or fewer than 30 candles available.'],
      confluenceScore: {
        score: 0,
        maxScore: 100,
        label: 'RULE_BASED_CONFLUENCE_NOT_PROBABILITY',
      },
      dataFreshness: input.dataFreshness,
      suggestedMonitoringTimeframe: input.timeframe,
      conditionalHoldingGuidance: 'Wait until fresh market quotes resume.',
      pineSourceStatus:
        pineReqs.liquidity_hunter.status === 'READY' &&
        pineReqs.htf_sweep_cisd.status === 'READY'
          ? 'READY'
          : 'PENDING_PINE_SOURCE',
      blockedReason: 'Market data stale or insufficient history.',
    };
  }

  const closedCandles = input.candles.filter((c) => c.isClosed);
  const indicators = computeIndicatorSnapshot(closedCandles, 5);
  const htfIndicators =
    input.htfCandles && input.htfCandles.length >= 25
      ? computeIndicatorSnapshot(input.htfCandles.filter((c) => c.isClosed), 5)
      : null;

  const htfBias: MarketDirection = htfIndicators?.structureBias ?? indicators.structureBias;
  const lastCandle = closedCandles[closedCandles.length - 1];
  const lastAtr = indicators.atr14[indicators.atr14.length - 1] ?? lastCandle.close * 0.002;
  const lastRsi = indicators.rsi14[indicators.rsi14.length - 1] ?? 50;
  const lastVwap = indicators.vwap[indicators.vwap.length - 1];

  const supportingEvidence: string[] = [];
  const conflictingEvidence: string[] = [];
  let score = 0;

  let marketDirection: MarketDirection = indicators.structureBias;

  if (indicators.structureBias === 'UP') {
    score += 25;
    supportingEvidence.push('LTF EMA9 > EMA21 bullish alignment on closed candle.');
  } else if (indicators.structureBias === 'DOWN') {
    score += 25;
    supportingEvidence.push('LTF EMA9 < EMA21 bearish alignment on closed candle.');
  } else {
    conflictingEvidence.push('LTF EMA9/EMA21 structure is neutral/choppy.');
  }

  if (htfBias === marketDirection && marketDirection !== 'UNCERTAIN') {
    score += 25;
    supportingEvidence.push(`Higher timeframe bias aligns (${htfBias}).`);
  } else if (htfBias !== 'UNCERTAIN' && marketDirection !== 'UNCERTAIN' && htfBias !== marketDirection) {
    conflictingEvidence.push(`Higher timeframe bias (${htfBias}) conflicts with LTF (${marketDirection}).`);
    marketDirection = 'UNCERTAIN';
  }

  if (indicators.vwapAvailable && lastVwap !== null) {
    if (marketDirection === 'UP' && lastCandle.close > lastVwap) {
      score += 15;
      supportingEvidence.push(`Price (${lastCandle.close.toFixed(1)}) holding above VWAP (${lastVwap.toFixed(1)}).`);
    } else if (marketDirection === 'DOWN' && lastCandle.close < lastVwap) {
      score += 15;
      supportingEvidence.push(`Price (${lastCandle.close.toFixed(1)}) holding below VWAP (${lastVwap.toFixed(1)}).`);
    } else {
      conflictingEvidence.push(`Price relative to VWAP (${lastVwap.toFixed(1)}) does not confirm direction.`);
    }
  } else {
    conflictingEvidence.push('VWAP excluded: valid traded volume unavailable for index feed.');
  }

  if (marketDirection === 'UP' && lastRsi >= 52 && lastRsi <= 72) {
    score += 15;
    supportingEvidence.push(`RSI(14) at ${lastRsi.toFixed(1)} supports bullish momentum without extreme exhaustion.`);
  } else if (marketDirection === 'DOWN' && lastRsi <= 48 && lastRsi >= 28) {
    score += 15;
    supportingEvidence.push(`RSI(14) at ${lastRsi.toFixed(1)} supports bearish momentum without extreme exhaustion.`);
  }

  if (input.indiaVix && input.indiaVix > 24) {
    conflictingEvidence.push(`Elevated India VIX (${input.indiaVix.toFixed(2)}) increases gap & stop-hunting risk.`);
  }

  // Incorporate YouTube / Hybrid stream rules if applicable
  const inst = input.latestStreamInstruction ?? null;
  if (input.strategyMode === 'youtube_stream' || input.strategyMode === 'hybrid') {
    if (!inst) {
      conflictingEvidence.push('No active YouTube/stream instruction available.');
      if (input.strategyMode === 'youtube_stream') {
        marketDirection = 'UNCERTAIN';
      }
    } else if (inst.validationStatus === 'REJECTED_NEGATION') {
      conflictingEvidence.push(`Stream instruction blocks entry: "${inst.evidenceExcerpt}"`);
      marketDirection = 'UNCERTAIN';
    } else if (inst.validationStatus !== 'VALID') {
      conflictingEvidence.push(
        `Stream instruction not actionable (${inst.validationStatus}): ${inst.rejectionReasons.join(' ')}`,
      );
      if (input.strategyMode === 'youtube_stream') {
        marketDirection = 'UNCERTAIN';
      }
    } else if (inst.action === 'BUY' && inst.optionType) {
      const streamDir: MarketDirection = inst.optionType === 'CE' ? 'UP' : 'DOWN';
      if (input.strategyMode === 'youtube_stream') {
        marketDirection = streamDir;
        score += 30;
        supportingEvidence.push(`Valid stream instruction: ${inst.evidenceExcerpt}`);
      } else if (marketDirection === streamDir) {
        score += 20;
        supportingEvidence.push(`Stream ${inst.optionType} instruction aligns with technical direction.`);
      } else {
        conflictingEvidence.push(
          `Conflict: Stream signals ${streamDir} (${inst.optionType}) while technical structure is ${marketDirection}.`,
        );
        marketDirection = 'UNCERTAIN';
      }
    }
  }

  // Option chain and capital/risk validation
  const optionEval = selectBestOptionContract({
    snapshot: input.optionChain,
    direction: marketDirection,
    riskSettings: input.riskSettings,
    brokerFundsInr: input.brokerFundsInr,
  });

  if (optionEval.status === 'SELECTED' && optionEval.selected) {
    score = Math.min(100, score + 15);
    supportingEvidence.push(...optionEval.reasons);
  } else {
    conflictingEvidence.push(...optionEval.reasons);
  }

  // Note clearly if combined/hybrid is missing the two Pine scripts
  const pineWarning =
    pineReqs.liquidity_hunter.status === 'PENDING_PINE_SOURCE' ||
    pineReqs.htf_sweep_cisd.status === 'PENDING_PINE_SOURCE'
      ? 'Original Pine Script modules (Liquidity Hunter / HTF Sweep CISD) are awaiting source files; evaluation uses verified technical baseline + risk checks.'
      : null;
  if (pineWarning) {
    conflictingEvidence.push(pineWarning);
  }

  let state: SignalState = 'WAIT';
  if (optionEval.status === 'NO_TRADE' || marketDirection === 'UNCERTAIN') {
    state = marketDirection === 'UNCERTAIN' ? 'WAIT' : 'NO_TRADE';
  } else if (marketDirection === 'UP') {
    state = score >= 75 ? 'STRONG_BUY_CE' : 'BUY_CE';
  } else if (marketDirection === 'DOWN') {
    state = score >= 75 ? 'STRONG_BUY_PE' : 'BUY_PE';
  }

  const slDist = Number((lastAtr * 1.15).toFixed(2));
  const stopLoss =
    marketDirection === 'UP'
      ? Number((lastCandle.close - slDist).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close + slDist).toFixed(2))
        : null;
  const target1 =
    marketDirection === 'UP'
      ? Number((lastCandle.close + slDist * 1.5).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close - slDist * 1.5).toFixed(2))
        : null;
  const target2 =
    marketDirection === 'UP'
      ? Number((lastCandle.close + slDist * 2.5).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close - slDist * 2.5).toFixed(2))
        : null;
  const target3 =
    marketDirection === 'UP'
      ? Number((lastCandle.close + slDist * 4.0).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close - slDist * 4.0).toFixed(2))
        : null;

  return {
    signalId,
    index: input.index,
    exchange,
    state,
    marketDirection,
    higherTimeframeBias: htfBias,
    signalTimeframe: input.timeframe,
    timestampUtc: nowUtc,
    strategySource: input.strategyMode,
    confirmationStatus:
      state === 'WAIT' || state === 'NO_TRADE' ? 'PENDING' : 'CONFIRMED',
    entryCondition:
      optionEval.selected && state !== 'WAIT' && state !== 'NO_TRADE'
        ? `Closed-candle confirmation on ${input.timeframe}; consider ${optionEval.selected.tradingSymbol} near ₹${optionEval.selected.ltp.toFixed(2)}`
        : 'Wait for aligned HTF + LTF structure and verified option-chain liquidity.',
    entryZone:
      marketDirection !== 'UNCERTAIN'
        ? {
            min: Number((lastCandle.close - lastAtr * 0.25).toFixed(2)),
            max: Number((lastCandle.close + lastAtr * 0.25).toFixed(2)),
          }
        : null,
    stopLoss,
    target1,
    target2,
    target3,
    riskRewardRatio: optionEval.sizing?.riskRewardRatio ?? (stopLoss !== null ? 1.5 : null),
    invalidationConditions: [
      stopLoss !== null
        ? `Index closes beyond structural invalidation ${stopLoss.toFixed(2)}`
        : 'Direction remains unconfirmed',
      'Quote data turns STALE or daily loss ceiling is hit',
    ],
    signalExpiryUtc: expiryUtc,
    supportingEvidence,
    conflictingEvidence,
    confluenceScore: {
      score,
      maxScore: 100,
      label: 'RULE_BASED_CONFLUENCE_NOT_PROBABILITY',
    },
    dataFreshness: input.dataFreshness,
    suggestedMonitoringTimeframe: input.timeframe,
    conditionalHoldingGuidance:
      'Hold only while price remains above/below structural invalidation and prior to 15:20 IST intraday square-off review.',
    pineSourceStatus:
      pineReqs.liquidity_hunter.status === 'READY' &&
      pineReqs.htf_sweep_cisd.status === 'READY'
        ? 'READY'
        : 'PENDING_PINE_SOURCE',
    blockedReason:
      state === 'NO_TRADE'
        ? conflictingEvidence[0] ?? 'Risk or option-chain filter blocked trade.'
        : null,
  };
}
