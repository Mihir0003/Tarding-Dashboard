import { z } from 'zod';
import { BrokerIdSchema, ExecutionModeSchema } from './broker.js';
import { ExchangeSchema, IndexSymbolSchema, OptionTypeSchema } from './market.js';
import { StrategyModeSchema } from './strategy.js';

export const OrderLifecycleStateSchema = z.enum([
  'DRAFT',
  'VALIDATED',
  'AWAITING_CONFIRMATION',
  'SUBMITTED',
  'ACKNOWLEDGED',
  'OPEN',
  'PARTIALLY_FILLED',
  'FILLED',
  'REJECTED',
  'CANCELLED',
  'UNKNOWN',
]);
export type OrderLifecycleState = z.infer<typeof OrderLifecycleStateSchema>;

export const OrderSideSchema = z.enum(['BUY', 'SELL']);
export type OrderSide = z.infer<typeof OrderSideSchema>;

export const OrderTypeSchema = z.enum(['LIMIT', 'MARKET', 'SL', 'SL-M']);
export type OrderType = z.infer<typeof OrderTypeSchema>;

export const OrderSafetyChecksSchema = z.object({
  userAuthenticated: z.boolean(),
  brokerConnected: z.boolean(),
  quoteFresh: z.boolean(),
  instrumentVerified: z.boolean(),
  riskApproved: z.boolean(),
  dailyLossOk: z.boolean(),
  duplicateChecked: z.boolean(),
  explicitApproved: z.boolean(),
  liveKillSwitchAllows: z.boolean(),
});
export type OrderSafetyChecks = z.infer<typeof OrderSafetyChecksSchema>;

export const OrderProductTypeSchema = z.enum(['NRML', 'MIS', 'CARRYFORWARD', 'INTRADAY', 'CNC']);
export type OrderProductType = z.infer<typeof OrderProductTypeSchema>;

export const OrderTicketSchema = z.object({
  orderId: z.string(),
  brokerOrderId: z.string().nullable(),
  idempotencyKey: z.string(),
  brokerId: BrokerIdSchema,
  executionMode: ExecutionModeSchema,
  strategySource: StrategyModeSchema,
  side: OrderSideSchema,
  index: IndexSymbolSchema,
  exchange: ExchangeSchema,
  tradingSymbol: z.string(),
  instrumentToken: z.string(),
  strike: z.number(),
  expiry: z.string(),
  optionType: OptionTypeSchema,
  lots: z.number().int().positive(),
  lotSize: z.number().int().positive(),
  quantity: z.number().int().positive(),
  filledQuantity: z.number().int().nonnegative(),
  averageFillPrice: z.number().nonnegative().nullable(),
  productType: OrderProductTypeSchema.optional(),
  validity: z.enum(['DAY', 'IOC']).optional(),
  orderType: OrderTypeSchema,
  limitPrice: z.number().nonnegative().nullable(),
  triggerPrice: z.number().nonnegative().nullable(),
  stopLoss: z.number().nonnegative().nullable(),
  target1: z.number().nonnegative().nullable(),
  target2: z.number().nonnegative().nullable(),
  status: OrderLifecycleStateSchema,
  approvalHash: z.string(),
  confirmationExpiresAtUtc: z.string(),
  createdAtUtc: z.string(),
  updatedAtUtc: z.string(),
  checks: OrderSafetyChecksSchema,
  estimatedChargesInr: z.number().nonnegative(),
  rejectionReason: z.string().nullable(),
  isSimulated: z.boolean(),
});
export type OrderTicket = z.infer<typeof OrderTicketSchema>;

export const PositionRecordSchema = z.object({
  positionId: z.string(),
  brokerId: BrokerIdSchema,
  executionMode: ExecutionModeSchema,
  strategySource: StrategyModeSchema,
  index: IndexSymbolSchema,
  exchange: ExchangeSchema,
  tradingSymbol: z.string(),
  instrumentToken: z.string(),
  strike: z.number(),
  expiry: z.string(),
  optionType: OptionTypeSchema,
  lotSize: z.number().int().positive(),
  filledQuantity: z.number().int().nonnegative(),
  remainingQuantity: z.number().int().nonnegative(),
  averageEntryPrice: z.number().nonnegative(),
  currentMarketPrice: z.number().nonnegative(),
  unrealizedPnlInr: z.number(),
  realizedPnlInr: z.number(),
  stopLoss: z.number().nullable(),
  stopLossStatus: z.enum(['ACTIVE_BROKER_SL', 'SOFTWARE_MONITORED', 'NONE']),
  target1: z.number().nullable(),
  target2: z.number().nullable(),
  targetStatus: z.enum(['PENDING', 'PARTIAL_BOOKED', 'TARGET_REACHED', 'NONE']),
  openedAtUtc: z.string(),
  isSimulated: z.boolean(),
});
export type PositionRecord = z.infer<typeof PositionRecordSchema>;

export const TradeJournalEntrySchema = z.object({
  journalId: z.string(),
  tradeDateIst: z.string(),
  brokerId: BrokerIdSchema,
  executionMode: ExecutionModeSchema,
  strategySource: StrategyModeSchema,
  index: IndexSymbolSchema,
  contract: z.string(),
  entryTimeUtc: z.string(),
  exitTimeUtc: z.string().nullable(),
  quantity: z.number().int().positive(),
  entryPremium: z.number().nonnegative(),
  exitPremium: z.number().nonnegative().nullable(),
  stopLoss: z.number().nullable(),
  targets: z.array(z.number()),
  realizedPnlInr: z.number(),
  chargesInr: z.number().nonnegative(),
  signalEvidence: z.array(z.string()),
  transcriptExcerpt: z.string().nullable(),
  exitReason: z.string().nullable(),
  executionStatus: z.string(),
  notes: z.string(),
  isSimulated: z.boolean(),
});
export type TradeJournalEntry = z.infer<typeof TradeJournalEntrySchema>;

export const DailyReportSchema = z.object({
  reportDateIst: z.string(),
  generatedAtUtc: z.string(),
  isSimulated: z.boolean(),
  totalTrades: z.number().int(),
  winningTrades: z.number().int(),
  losingTrades: z.number().int(),
  grossPnlInr: z.number(),
  totalChargesInr: z.number(),
  netPnlInr: z.number(),
  breakdownByStrategy: z.array(
    z.object({
      strategySource: StrategyModeSchema,
      executionMode: ExecutionModeSchema,
      trades: z.number().int(),
      netPnlInr: z.number(),
    }),
  ),
  observations: z.array(z.string()),
});
export type DailyReport = z.infer<typeof DailyReportSchema>;
