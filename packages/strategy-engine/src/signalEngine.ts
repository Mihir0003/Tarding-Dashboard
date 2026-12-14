import {
  Candle,
  CapitalRiskSettings,
  CombinedStrategySettings,
  DataFreshnessStatus,
  ExtractedInstruction,
  IndicatorConfig,
  IndexSymbol,
  MarketDirection,
  OptionCandidateSummary,
  OptionChainSnapshot,
  SignalState,
  StrategyMode,
  Timeframe,
  TradingSignal,
} from '@liquidity-intelligence/shared-types';
import { computeIndicatorSnapshot } from './indicators.js';
import {
  aggregateCandles,
  getDefaultHigherTimeframe,
} from './marketStructure.js';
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
  indicatorsConfig?: Partial<IndicatorConfig>;
  combinedSettings?: Partial<CombinedStrategySettings>;
  nowUtc?: string;
}

const DEFAULT_INDICATORS: IndicatorConfig = {
  vwap: true,
  ema9: true,
  ema21: true,
  ema50: false,
  ema200: false,
  rsi: true,
  macd: false,
  atr: true,
  adx: false,
  volumeConfirmation: false,
  pdhPdl: true,
  orb: false,
  indiaVixFilter: true,
  oiFilter: true,
  ivFilter: false,
};

const EMPTY_STRUCTURE_DETECTIONS = {
  liquiditySweeps: 0,
  cisdSignals: 0,
  orderBlocks: 0,
  breakerBlocks: 0,
  fvgs: 0,
  ifvgs: 0,
  atrDisplacementMet: false,
};

function toSentimentLabel(dir: MarketDirection): 'BULLISH' | 'BEARISH' | 'NEUTRAL' {
  if (dir === 'UP') return 'BULLISH';
  if (dir === 'DOWN') return 'BEARISH';
  return 'NEUTRAL';
}

export function generateTradingSignal(input: SignalGenerationInput): TradingSignal {
  const nowUtc = input.nowUtc ?? new Date().toISOString();
  const exchange = input.index === 'SENSEX' ? 'BSE' : 'NSE';
  const higherTimeframe =
    input.combinedSettings?.higherTimeframe ?? getDefaultHigherTimeframe(input.timeframe);
  const signalId = `sig-${input.index.replace(/\s+/g, '')}-${input.timeframe}-${Date.now()}`;
  const expiryUtc = new Date(Date.parse(nowUtc) + 15 * 60 * 1000).toISOString();
  const pineReqs = getPineStrategyRequirements({
    hasLiquidityHunterSource: input.hasLiquidityHunterSource,
    hasHtfSweepCisdSource: input.hasHtfSweepCisdSource,
  });
  const indCfg: IndicatorConfig = { ...DEFAULT_INDICATORS, ...input.indicatorsConfig };
  const swingLen = input.combinedSettings?.liquiditySwingLength ?? 5;
  const minDispAtr = input.combinedSettings?.minDisplacementAtr ?? 0.5;
  const stopBufAtr = input.combinedSettings?.stopBufferAtr ?? 0.15;
  const targetRs = input.combinedSettings?.targetRMultiples ?? [1.5, 2.5, 4.0];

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
      sentimentLabel: 'NEUTRAL',
      marketDirection: 'UNCERTAIN',
      higherTimeframeBias: 'UNCERTAIN',
      signalTimeframe: input.timeframe,
      higherTimeframe,
      timestampUtc: nowUtc,
      strategySource: input.strategyMode,
      confirmationStatus: 'UNAVAILABLE',
      entryLifecycleState: 'NOT_APPLICABLE',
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
      optionCandidate: null,
      structureDetections: EMPTY_STRUCTURE_DETECTIONS,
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
      sentimentLabel: 'NEUTRAL',
      marketDirection: 'UNCERTAIN',
      higherTimeframeBias: 'UNCERTAIN',
      signalTimeframe: input.timeframe,
      higherTimeframe,
      timestampUtc: nowUtc,
      strategySource: input.strategyMode,
      confirmationStatus: 'UNAVAILABLE',
      entryLifecycleState: 'NOT_APPLICABLE',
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
      optionCandidate: null,
      structureDetections: EMPTY_STRUCTURE_DETECTIONS,
      dataFreshness: input.dataFreshness,
      suggestedMonitoringTimeframe: input.timeframe,
      conditionalHoldingGuidance:
        'No trade: original HTF Sweep CISD Pine Script source has not been provided yet.',
      pineSourceStatus: 'PENDING_PINE_SOURCE',
      blockedReason: pineReqs.htf_sweep_cisd.message,
    };
  }

  // Strictly evaluate closed candles only (prevent unconfirmed candle & look-ahead bias)
  const closedCandles = input.candles.filter((c) => c.isClosed);

  if (input.dataFreshness === 'STALE' || closedCandles.length < 30) {
    const reason =
      input.dataFreshness === 'STALE'
        ? 'Market data is STALE; new trade signals are blocked.'
        : 'Insufficient closed candles (minimum 30 closed bars required).';
    return {
      signalId,
      index: input.index,
      exchange,
      state: 'NO_TRADE',
      sentimentLabel: 'NEUTRAL',
      marketDirection: 'UNCERTAIN',
      higherTimeframeBias: 'UNCERTAIN',
      signalTimeframe: input.timeframe,
      higherTimeframe,
      timestampUtc: nowUtc,
      strategySource: input.strategyMode,
      confirmationStatus: 'INVALIDATED',
      entryLifecycleState: 'INVALIDATED',
      entryCondition: 'Fresh closed-candle market data required.',
      entryZone: null,
      stopLoss: null,
      target1: null,
      target2: null,
      target3: null,
      riskRewardRatio: null,
      invalidationConditions: [reason],
      signalExpiryUtc: expiryUtc,
      supportingEvidence: [],
      conflictingEvidence: [reason],
      confluenceScore: {
        score: 0,
        maxScore: 100,
        label: 'RULE_BASED_CONFLUENCE_NOT_PROBABILITY',
      },
      optionCandidate: null,
      structureDetections: EMPTY_STRUCTURE_DETECTIONS,
      dataFreshness: input.dataFreshness,
      suggestedMonitoringTimeframe: input.timeframe,
      conditionalHoldingGuidance: 'Wait until fresh closed-candle quotes resume.',
      pineSourceStatus:
        pineReqs.liquidity_hunter.status === 'READY' &&
        pineReqs.htf_sweep_cisd.status === 'READY'
          ? 'READY'
          : 'PENDING_PINE_SOURCE',
      blockedReason: reason,
    };
  }

  const indicators = computeIndicatorSnapshot(closedCandles, swingLen, minDispAtr);

  // Use supplied HTF candles or aggregate deterministically from LTF closed candles
  const resolvedHtfCandles =
    input.htfCandles && input.htfCandles.filter((c) => c.isClosed).length >= 25
      ? input.htfCandles.filter((c) => c.isClosed)
      : aggregateCandles(closedCandles, higherTimeframe).filter((c) => c.isClosed);

  const htfIndicators =
    resolvedHtfCandles.length >= 22
      ? computeIndicatorSnapshot(resolvedHtfCandles, swingLen, minDispAtr)
      : null;

  const htfBias: MarketDirection = htfIndicators?.structureBias ?? indicators.structureBias;
  const lastCandle = closedCandles[closedCandles.length - 1];
  const lastAtr = indicators.atr14[indicators.atr14.length - 1] ?? lastCandle.close * 0.002;
  const lastRsi = indicators.rsi14[indicators.rsi14.length - 1] ?? 50;
  const lastAdx = indicators.adx14[indicators.adx14.length - 1];
  const lastVwap = indicators.vwap[indicators.vwap.length - 1];
  const lastEma50 = indicators.ema50[indicators.ema50.length - 1];

  const supportingEvidence: string[] = [];
  const conflictingEvidence: string[] = [];
  let score = 0;

  let marketDirection: MarketDirection = indicators.structureBias;

  if (indCfg.ema9 && indCfg.ema21) {
    if (indicators.structureBias === 'UP') {
      score += 20;
      supportingEvidence.push('LTF EMA9 > EMA21 bullish alignment on closed candle.');
    } else if (indicators.structureBias === 'DOWN') {
      score += 20;
      supportingEvidence.push('LTF EMA9 < EMA21 bearish alignment on closed candle.');
    } else {
      conflictingEvidence.push('LTF EMA9/EMA21 structure is neutral/choppy.');
    }
  }

  if (indCfg.ema50 && lastEma50 !== null) {
    if (marketDirection === 'UP' && lastCandle.close > lastEma50) {
      score += 10;
      supportingEvidence.push(`Price above EMA50 (${lastEma50.toFixed(1)}).`);
    } else if (marketDirection === 'DOWN' && lastCandle.close < lastEma50) {
      score += 10;
      supportingEvidence.push(`Price below EMA50 (${lastEma50.toFixed(1)}).`);
    } else if (marketDirection !== 'UNCERTAIN') {
      conflictingEvidence.push(`Price counter to EMA50 (${lastEma50.toFixed(1)}).`);
    }
  }

  if (input.combinedSettings?.higherTimeframeBiasEnabled !== false) {
    if (htfBias === marketDirection && marketDirection !== 'UNCERTAIN') {
      score += 20;
      supportingEvidence.push(`Higher timeframe (${higherTimeframe}) bias aligns (${htfBias}).`);
    } else if (
      htfBias !== 'UNCERTAIN' &&
      marketDirection !== 'UNCERTAIN' &&
      htfBias !== marketDirection
    ) {
      conflictingEvidence.push(
        `Conflicting timeframes: HTF (${higherTimeframe}) is ${htfBias} while LTF (${input.timeframe}) is ${marketDirection}.`,
      );
      marketDirection = 'UNCERTAIN';
    }
  }

  // Smart-money structural detections (sweeps, CISD, breaker blocks, FVG/IFVG)
  const latestSweep = indicators.structure.sweeps[indicators.structure.sweeps.length - 1];
  const latestCisd = indicators.structure.cisds[indicators.structure.cisds.length - 1];
  if (latestSweep && marketDirection !== 'UNCERTAIN') {
    const sweepDir = latestSweep.bias === 'BULLISH' ? 'UP' : 'DOWN';
    if (sweepDir === marketDirection) {
      score += 15;
      supportingEvidence.push(
        `Recent ${latestSweep.bias.toLowerCase()} liquidity sweep @ ${latestSweep.sweptLevel.toFixed(1)}.`,
      );
    }
  }
  if (latestCisd && marketDirection !== 'UNCERTAIN') {
    const cisdDir = latestCisd.bias === 'BULLISH' ? 'UP' : 'DOWN';
    if (cisdDir === marketDirection) {
      score += 10;
      supportingEvidence.push(
        `CISD confirmation @ ${latestCisd.triggerPrice.toFixed(1)}.`,
      );
    }
  }
  if (indicators.structure.atrDisplacementMet) {
    supportingEvidence.push('Recent candle met minimum ATR displacement threshold.');
  }

  if (indCfg.vwap) {
    if (indicators.vwapAvailable && lastVwap !== null) {
      if (marketDirection === 'UP' && lastCandle.close > lastVwap) {
        score += 10;
        supportingEvidence.push(
          `Price (${lastCandle.close.toFixed(1)}) above VWAP (${lastVwap.toFixed(1)}).`,
        );
      } else if (marketDirection === 'DOWN' && lastCandle.close < lastVwap) {
        score += 10;
        supportingEvidence.push(
          `Price (${lastCandle.close.toFixed(1)}) below VWAP (${lastVwap.toFixed(1)}).`,
        );
      } else if (marketDirection !== 'UNCERTAIN') {
        conflictingEvidence.push(
          `Price relative to VWAP (${lastVwap.toFixed(1)}) does not confirm direction.`,
        );
      }
    } else {
      conflictingEvidence.push('VWAP excluded: valid traded volume unavailable for spot index feed.');
    }
  }

  if (indCfg.volumeConfirmation && !indicators.vwapAvailable) {
    conflictingEvidence.push(
      'Volume confirmation filter enabled, but candle feed lacks valid traded volume.',
    );
  }

  if (indCfg.rsi) {
    if (marketDirection === 'UP' && lastRsi >= 52 && lastRsi <= 74) {
      score += 10;
      supportingEvidence.push(`RSI(14) at ${lastRsi.toFixed(1)} supports bullish momentum.`);
    } else if (marketDirection === 'DOWN' && lastRsi <= 48 && lastRsi >= 26) {
      score += 10;
      supportingEvidence.push(`RSI(14) at ${lastRsi.toFixed(1)} supports bearish momentum.`);
    }
  }

  if (indCfg.adx && lastAdx !== null) {
    if (lastAdx >= 20) {
      score += 5;
      supportingEvidence.push(`ADX(14) at ${lastAdx.toFixed(1)} indicates directional trend strength.`);
    } else {
      conflictingEvidence.push(`ADX(14) at ${lastAdx.toFixed(1)} suggests weak/range-bound trend.`);
    }
  }

  if (indCfg.pdhPdl && indicators.pdh !== null && indicators.pdl !== null) {
    if (marketDirection === 'UP' && lastCandle.close > indicators.pdh) {
      supportingEvidence.push(`Closed above Previous Day High (${indicators.pdh.toFixed(1)}).`);
    } else if (marketDirection === 'DOWN' && lastCandle.close < indicators.pdl) {
      supportingEvidence.push(`Closed below Previous Day Low (${indicators.pdl.toFixed(1)}).`);
    }
  }

  if (indCfg.indiaVixFilter && input.indiaVix && input.indiaVix > 24) {
    conflictingEvidence.push(
      `Elevated India VIX (${input.indiaVix.toFixed(2)}) increases gap & stop-hunting risk.`,
    );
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
        score += 15;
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

  let optionCandidate: OptionCandidateSummary | null = null;
  if (optionEval.status === 'SELECTED' && optionEval.selected && optionEval.sizing) {
    score = Math.min(100, score + 10);
    supportingEvidence.push(...optionEval.reasons);
    optionCandidate = {
      tradingSymbol: optionEval.selected.tradingSymbol,
      exchange: optionEval.selected.exchange,
      strike: optionEval.selected.strike,
      expiry: optionEval.selected.expiry,
      optionType: optionEval.selected.optionType,
      ltp: optionEval.selected.ltp,
      lotSize: optionEval.selected.lotSize,
      liquidityScore: optionEval.selected.liquidityScore,
      permissibleLots: optionEval.sizing.permissibleLots,
      quantity: optionEval.sizing.quantity,
      requiredPremiumInr: optionEval.sizing.requiredPremiumInr,
      estimatedChargesInr: Number(
        (
          optionEval.sizing.estimatedBrokerageInr +
          optionEval.sizing.estimatedTaxesAndChargesInr +
          optionEval.sizing.estimatedSlippageInr
        ).toFixed(2),
      ),
      potentialLossAtStopInr: optionEval.sizing.potentialLossAtStopInr,
      conditionalTargetProfitInr: optionEval.sizing.conditionalTargetProfitInr,
      riskRewardRatio: optionEval.sizing.riskRewardRatio,
      optionStopLoss: optionEval.optionStopLoss,
      optionTarget1: optionEval.optionTarget1,
      optionTarget2: optionEval.optionTarget2,
    };
  } else {
    conflictingEvidence.push(...optionEval.reasons);
  }

  const pineWarning =
    pineReqs.liquidity_hunter.status === 'PENDING_PINE_SOURCE' ||
    pineReqs.htf_sweep_cisd.status === 'PENDING_PINE_SOURCE'
      ? 'Original Pine Script modules (Liquidity Hunter / HTF Sweep CISD) are awaiting source files; evaluation uses verified technical baseline + risk checks.'
      : null;
  if (pineWarning) {
    conflictingEvidence.push(pineWarning);
  }

  let state: SignalState = 'WAIT';
  if (marketDirection === 'UNCERTAIN') {
    state = 'WAIT';
  } else if (optionEval.status === 'NO_TRADE') {
    state = 'NO_TRADE';
  } else if (marketDirection === 'UP') {
    state = score >= 75 ? 'STRONG_BUY_CE' : 'BUY_CE';
  } else if (marketDirection === 'DOWN') {
    state = score >= 75 ? 'STRONG_BUY_PE' : 'BUY_PE';
  }

  const slDist = Number((lastAtr * (1 + stopBufAtr)).toFixed(2));
  const stopLoss =
    marketDirection === 'UP'
      ? Number((lastCandle.close - slDist).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close + slDist).toFixed(2))
        : null;
  const target1 =
    marketDirection === 'UP'
      ? Number((lastCandle.close + slDist * targetRs[0]).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close - slDist * targetRs[0]).toFixed(2))
        : null;
  const target2 =
    marketDirection === 'UP'
      ? Number((lastCandle.close + slDist * targetRs[1]).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close - slDist * targetRs[1]).toFixed(2))
        : null;
  const target3 =
    marketDirection === 'UP'
      ? Number((lastCandle.close + slDist * targetRs[2]).toFixed(2))
      : marketDirection === 'DOWN'
        ? Number((lastCandle.close - slDist * targetRs[2]).toFixed(2))
        : null;

  return {
    signalId,
    index: input.index,
    exchange,
    state,
    sentimentLabel: toSentimentLabel(marketDirection),
    marketDirection,
    higherTimeframeBias: htfBias,
    signalTimeframe: input.timeframe,
    higherTimeframe,
    timestampUtc: nowUtc,
    strategySource: input.strategyMode,
    confirmationStatus:
      state === 'WAIT' || state === 'NO_TRADE' ? 'PENDING' : 'CONFIRMED',
    entryLifecycleState:
      state === 'WAIT' || state === 'NO_TRADE' ? 'NOT_APPLICABLE' : 'PENDING_LIMIT',
    entryCondition:
      optionCandidate && state !== 'WAIT' && state !== 'NO_TRADE'
        ? `Closed-candle confirmation on ${input.timeframe} (HTF ${higherTimeframe}); consider ${optionCandidate.tradingSymbol} near ₹${optionCandidate.ltp.toFixed(2)}`
        : 'Wait for aligned HTF + LTF structure, valid option-chain liquidity, and risk budget approval.',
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
    riskRewardRatio: optionCandidate?.riskRewardRatio ?? (stopLoss !== null ? targetRs[0] : null),
    invalidationConditions: [
      stopLoss !== null
        ? `Index closes beyond structural invalidation ${stopLoss.toFixed(2)}`
        : 'Direction remains unconfirmed',
      'Quote data turns STALE, stream ends, or daily loss ceiling is hit',
    ],
    signalExpiryUtc: expiryUtc,
    supportingEvidence,
    conflictingEvidence,
    confluenceScore: {
      score: Math.min(100, score),
      maxScore: 100,
      label: 'RULE_BASED_CONFLUENCE_NOT_PROBABILITY',
    },
    optionCandidate,
    structureDetections: {
      liquiditySweeps: indicators.structure.sweeps.length,
      cisdSignals: indicators.structure.cisds.length,
      orderBlocks: indicators.structure.orderBlocks.length,
      breakerBlocks: indicators.structure.breakerBlocks.length,
      fvgs: indicators.structure.fvgs.length,
      ifvgs: indicators.structure.ifvgs.length,
      atrDisplacementMet: indicators.structure.atrDisplacementMet,
    },
    dataFreshness: input.dataFreshness,
    suggestedMonitoringTimeframe: input.timeframe,
    conditionalHoldingGuidance:
      'Hold only while index remains on the valid side of structural invalidation, option stop-loss holds, and prior to 15:20 IST intraday square-off review.',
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
