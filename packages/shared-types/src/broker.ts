import { z } from 'zod';
import { IndexSymbolSchema } from './market.js';

export const BrokerIdSchema = z.enum(['mock', 'groww', 'angel_one']);
export type BrokerId = z.infer<typeof BrokerIdSchema>;

export const ExecutionModeSchema = z.enum([
  'MONITOR_ONLY',
  'PAPER_TRADING',
  'CONFIRMED_LIVE',
]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const BrokerConnectionStatusSchema = z.enum([
  'NOT_CONNECTED',
  'CONFIGURATION_REQUIRED',
  'AUTHENTICATION_REQUIRED',
  'CONNECTING',
  'CONNECTED_READ_ONLY',
  'CONNECTED_TRADING',
  'SESSION_EXPIRED',
  'CONNECTION_FAILED',
  'RATE_LIMITED',
  // Legacy aliases retained only for backward-compatible test/DB deserialization
  'CONNECTED',
  'DISCONNECTED',
  'EXPIRED',
  'REQUIRES_AUTH',
  'SUBSCRIPTION_REQUIRED',
  'ERROR',
]);
export type BrokerConnectionStatus = z.infer<typeof BrokerConnectionStatusSchema>;

export const BrokerAccountSummarySchema = z.object({
  brokerId: BrokerIdSchema,
  displayName: z.string(),
  status: BrokerConnectionStatusSchema,
  apiAccessStatus: z.string(),
  accountIdentifierMasked: z.string().nullable().optional(),
  marketDataPermission: z.boolean(),
  executionPermission: z.boolean(),
  availableFundsInr: z.number().nonnegative(),
  availableMarginInr: z.number().nonnegative().optional(),
  marginUsedInr: z.number().nonnegative(),
  sessionExpiryUtc: z.string().nullable(),
  lastSyncUtc: z.string().nullable(),
  isActiveExecutionBroker: z.boolean(),
  isActiveDataProvider: z.boolean(),
  isSimulated: z.boolean(),
  staticIpRequired: z.boolean(),
  staticIpConfigured: z.boolean(),
  lastError: z.string().nullable().optional(),
  notes: z.string(),
});
export type BrokerAccountSummary = z.infer<typeof BrokerAccountSummarySchema>;

export const CapitalRiskSettingsSchema = z.object({
  totalAvailableCapitalInr: z.number().nonnegative(),
  allocatedTradingCapitalInr: z.number().nonnegative(),
  maxRiskPerTradeInr: z.number().positive(),
  maxDailyLossInr: z.number().positive(),
  maxTradesPerDay: z.number().int().min(1).max(50),
  maxOpenPositions: z.number().int().min(1).max(20),
  maxExposurePerIndexInr: z.number().positive(),
  allowNakedOptionSelling: z.literal(false).default(false),
  lateIntradayCutoffIst: z.string().default('15:00'),
  eodSquareOffReviewIst: z.string().default('15:20'),
});
export type CapitalRiskSettings = z.infer<typeof CapitalRiskSettingsSchema>;

export const PositionSizingInputSchema = z.object({
  index: IndexSymbolSchema,
  optionPremiumInr: z.number().positive(),
  stopLossPremiumInr: z.number().nonnegative(),
  targetPremiumInr: z.number().positive(),
  lotSize: z.number().int().positive(),
  brokerFundsInr: z.number().nonnegative().optional(),
  currentDailyLossInr: z.number().nonnegative().default(0),
  openPositionsCount: z.number().int().nonnegative().default(0),
  tradesTodayCount: z.number().int().nonnegative().default(0),
  currentIndexExposureInr: z.number().nonnegative().default(0),
  slippagePct: z.number().nonnegative().default(0.35),
  settings: CapitalRiskSettingsSchema,
});
export type PositionSizingInput = z.infer<typeof PositionSizingInputSchema>;

export const PositionSizingResultSchema = z.object({
  affordableLots: z.number().int().nonnegative(),
  riskAdjustedLots: z.number().int().nonnegative(),
  permissibleLots: z.number().int().nonnegative(),
  quantity: z.number().int().nonnegative(),
  requiredPremiumInr: z.number().nonnegative(),
  estimatedBrokerageInr: z.number().nonnegative(),
  estimatedTaxesAndChargesInr: z.number().nonnegative(),
  estimatedSlippageInr: z.number().nonnegative(),
  potentialLossAtStopInr: z.number().nonnegative(),
  conditionalTargetProfitInr: z.number().nonnegative(),
  riskRewardRatio: z.number().nonnegative(),
  maxExposureInr: z.number().nonnegative(),
  remainingAvailableCapitalInr: z.number().nonnegative(),
  decision: z.enum(['ALLOW_TRADE', 'NO_TRADE']),
  blockedReason: z.string().nullable(),
  stopLossDisclosure: z.string(),
});
export type PositionSizingResult = z.infer<typeof PositionSizingResultSchema>;
