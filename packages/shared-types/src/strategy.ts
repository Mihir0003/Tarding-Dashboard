import { z } from 'zod';
import {
  DataFreshnessStatusSchema,
  ExchangeSchema,
  IndexSymbolSchema,
  TimeframeSchema,
} from './market.js';

export const StrategyModeSchema = z.enum([
  'technical_liquidity_hunter',
  'technical_htf_cisd',
  'technical_combined',
  'youtube_stream',
  'hybrid',
]);
export type StrategyMode = z.infer<typeof StrategyModeSchema>;

export const SignalStateSchema = z.enum([
  'STRONG_BUY_CE',
  'BUY_CE',
  'STRONG_BUY_PE',
  'BUY_PE',
  'LONG_FUTURES',
  'SHORT_FUTURES',
  'WAIT',
  'NO_TRADE',
  'EXIT',
  'PARTIAL_EXIT',
  'CANCEL_PENDING',
  'MOVE_STOP_TO_BREAKEVEN',
]);
export type SignalState = z.infer<typeof SignalStateSchema>;

export const MarketDirectionSchema = z.enum(['UP', 'DOWN', 'UNCERTAIN']);
export type MarketDirection = z.infer<typeof MarketDirectionSchema>;

export const PineStrategyStatusSchema = z.enum([
  'READY',
  'PENDING_PINE_SOURCE',
]);
export type PineStrategyStatus = z.infer<typeof PineStrategyStatusSchema>;

export const IndicatorConfigSchema = z.object({
  vwap: z.boolean().default(true),
  ema9: z.boolean().default(true),
  ema21: z.boolean().default(true),
  ema50: z.boolean().default(false),
  ema200: z.boolean().default(false),
  rsi: z.boolean().default(true),
  macd: z.boolean().default(false),
  atr: z.boolean().default(true),
  adx: z.boolean().default(false),
  volumeConfirmation: z.boolean().default(false),
  pdhPdl: z.boolean().default(true),
  orb: z.boolean().default(false),
  indiaVixFilter: z.boolean().default(true),
  oiFilter: z.boolean().default(true),
  ivFilter: z.boolean().default(false),
});
export type IndicatorConfig = z.infer<typeof IndicatorConfigSchema>;

export const CombinedStrategySettingsSchema = z.object({
  primaryTimeframe: TimeframeSchema.default('5m'),
  higherTimeframe: TimeframeSchema.default('1h'),
  scalpingTimeframe: TimeframeSchema.default('3m'),
  scalpingHtf: TimeframeSchema.default('30m'),
  liquiditySwingLength: z.number().int().min(2).max(50).default(5),
  ltfPivotLength: z.number().int().min(2).max(20).default(3),
  htfLookback: z.number().int().min(3).max(50).default(10),
  atrPeriod: z.number().int().min(5).max(50).default(14),
  minDisplacementAtr: z.number().min(0.1).max(5).default(0.5),
  stopBufferAtr: z.number().min(0.05).max(2).default(0.15),
  cisdConfirmationRequired: z.boolean().default(true),
  breakerConfirmationRequired: z.boolean().default(true),
  higherTimeframeBiasEnabled: z.boolean().default(true),
  maxTradesPerDay: z.number().int().min(1).max(20).default(3),
  targetRMultiples: z.tuple([z.number(), z.number(), z.number()]).default([1.5, 2.5, 4.0]),
  moveToBreakevenAfterTarget1: z.boolean().default(true),
});
export type CombinedStrategySettings = z.infer<typeof CombinedStrategySettingsSchema>;

export const ChartOverlayLevelSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'LIQUIDITY_SWEEP',
    'PIVOT_HIGH',
    'PIVOT_LOW',
    'CISD',
    'ORDER_BLOCK',
    'BREAKER_BLOCK',
    'FVG',
    'IFVG',
    'ENTRY',
    'STOP_LOSS',
    'TARGET',
    'PDH',
    'PDL',
    'ORB_HIGH',
    'ORB_LOW',
  ]),
  label: z.string(),
  price: z.number(),
  priceHigh: z.number().optional(),
  priceLow: z.number().optional(),
  startTime: z.number().int(),
  endTime: z.number().int().optional(),
  bias: z.enum(['BULLISH', 'BEARISH', 'NEUTRAL']),
  isConfirmed: z.boolean(),
});
export type ChartOverlayLevel = z.infer<typeof ChartOverlayLevelSchema>;

export const OptionCandidateSummarySchema = z.object({
  tradingSymbol: z.string(),
  exchange: ExchangeSchema,
  strike: z.number(),
  expiry: z.string(),
  optionType: z.enum(['CE', 'PE']),
  ltp: z.number(),
  lotSize: z.number().int().positive(),
  liquidityScore: z.number(),
  permissibleLots: z.number().int().nonnegative(),
  quantity: z.number().int().nonnegative(),
  requiredPremiumInr: z.number().nonnegative(),
  estimatedChargesInr: z.number().nonnegative(),
  potentialLossAtStopInr: z.number().nonnegative(),
  conditionalTargetProfitInr: z.number().nonnegative(),
  riskRewardRatio: z.number().nonnegative(),
  optionStopLoss: z.number().nullable(),
  optionTarget1: z.number().nullable(),
  optionTarget2: z.number().nullable(),
});
export type OptionCandidateSummary = z.infer<typeof OptionCandidateSummarySchema>;

export const TradingSignalSchema = z.object({
  signalId: z.string(),
  index: IndexSymbolSchema,
  exchange: ExchangeSchema,
  state: SignalStateSchema,
  sentimentLabel: z.enum(['BULLISH', 'BEARISH', 'NEUTRAL']),
  marketDirection: MarketDirectionSchema,
  higherTimeframeBias: MarketDirectionSchema,
  signalTimeframe: TimeframeSchema,
  higherTimeframe: TimeframeSchema,
  timestampUtc: z.string(),
  strategySource: StrategyModeSchema,
  confirmationStatus: z.enum(['PENDING', 'CONFIRMED', 'INVALIDATED', 'UNAVAILABLE']),
  entryLifecycleState: z.enum([
    'PENDING_LIMIT',
    'FILLED',
    'INVALIDATED',
    'EXPIRED',
    'NOT_APPLICABLE',
  ]),
  entryCondition: z.string(),
  entryZone: z.object({
    min: z.number(),
    max: z.number(),
  }).nullable(),
  stopLoss: z.number().nullable(),
  target1: z.number().nullable(),
  target2: z.number().nullable(),
  target3: z.number().nullable(),
  riskRewardRatio: z.number().nullable(),
  invalidationConditions: z.array(z.string()),
  signalExpiryUtc: z.string(),
  supportingEvidence: z.array(z.string()),
  conflictingEvidence: z.array(z.string()),
  confluenceScore: z.object({
    score: z.number().min(0).max(100),
    maxScore: z.literal(100),
    label: z.literal('RULE_BASED_CONFLUENCE_NOT_PROBABILITY'),
  }),
  optionCandidate: OptionCandidateSummarySchema.nullable(),
  structureDetections: z.object({
    liquiditySweeps: z.number().int().nonnegative(),
    cisdSignals: z.number().int().nonnegative(),
    orderBlocks: z.number().int().nonnegative(),
    breakerBlocks: z.number().int().nonnegative(),
    fvgs: z.number().int().nonnegative(),
    ifvgs: z.number().int().nonnegative(),
    atrDisplacementMet: z.boolean(),
  }),
  dataFreshness: DataFreshnessStatusSchema,
  suggestedMonitoringTimeframe: TimeframeSchema,
  conditionalHoldingGuidance: z.string(),
  pineSourceStatus: PineStrategyStatusSchema,
  blockedReason: z.string().nullable(),
});
export type TradingSignal = z.infer<typeof TradingSignalSchema>;

export const BacktestRequestSchema = z.object({
  index: IndexSymbolSchema,
  timeframe: TimeframeSchema,
  strategyMode: StrategyModeSchema,
  initialCapitalInr: z.number().positive().default(100000),
  riskPerTradeInr: z.number().positive().default(2000),
  slippageBps: z.number().nonnegative().default(10),
  brokeragePerOrderInr: z.number().nonnegative().default(20),
  indicators: IndicatorConfigSchema.optional(),
  isOptionContractBacktest: z.boolean().default(false),
});
export type BacktestRequest = z.infer<typeof BacktestRequestSchema>;

export const BacktestTradeSchema = z.object({
  tradeId: z.string(),
  entryTimeUtc: z.string(),
  exitTimeUtc: z.string(),
  side: z.enum(['LONG_CALL', 'LONG_PUT', 'LONG_INDEX', 'SHORT_INDEX']),
  entryPrice: z.number(),
  exitPrice: z.number(),
  stopLoss: z.number(),
  target: z.number(),
  quantity: z.number().positive(),
  grossPnlInr: z.number(),
  chargesInr: z.number(),
  slippageInr: z.number(),
  netPnlInr: z.number(),
  rMultiple: z.number(),
  exitReason: z.enum(['TARGET_1', 'TARGET_2', 'STOP_LOSS', 'BREAKEVEN', 'EOD_CLOSE', 'INVALIDATION']),
});
export type BacktestTrade = z.infer<typeof BacktestTradeSchema>;

export const BacktestResultSchema = z.object({
  runId: z.string(),
  index: IndexSymbolSchema,
  timeframe: TimeframeSchema,
  strategyMode: StrategyModeSchema,
  status: z.enum(['COMPLETED', 'BLOCKED_MISSING_PINE_SOURCE']),
  blockedReason: z.string().nullable(),
  dataSourceType: z.enum(['UNDERLYING_INDEX_REPLAY', 'OPTION_CONTRACT_REPLAY']),
  disclosure: z.string(),
  metrics: z.object({
    totalTrades: z.number().int(),
    winningTrades: z.number().int(),
    losingTrades: z.number().int(),
    winRatePct: z.number(),
    netPnlInr: z.number(),
    grossProfitInr: z.number(),
    grossLossInr: z.number(),
    profitFactor: z.number(),
    maxDrawdownInr: z.number(),
    maxDrawdownPct: z.number(),
    averageRMultiple: z.number(),
    expectancyInr: z.number(),
    maxConsecutiveLosses: z.number().int(),
    totalChargesInr: z.number(),
    totalSlippageInr: z.number(),
  }),
  equityCurve: z.array(
    z.object({
      timestampUtc: z.string(),
      equityInr: z.number(),
      drawdownInr: z.number(),
    }),
  ),
  trades: z.array(BacktestTradeSchema),
});
export type BacktestResult = z.infer<typeof BacktestResultSchema>;
