import { z } from 'zod';

export const IndexSymbolSchema = z.enum(['NIFTY 50', 'SENSEX']);
export type IndexSymbol = z.infer<typeof IndexSymbolSchema>;

export const ExtendedIndexSymbolSchema = z.enum([
  'NIFTY 50',
  'SENSEX',
  'BANK NIFTY',
  'GIFT NIFTY',
  'INDIA VIX',
]);
export type ExtendedIndexSymbol = z.infer<typeof ExtendedIndexSymbolSchema>;

export const ExchangeSchema = z.enum(['NSE', 'BSE', 'NFO', 'BFO']);
export type Exchange = z.infer<typeof ExchangeSchema>;

export const TimeframeSchema = z.enum([
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '1d',
  '1w',
  '1M',
]);
export type Timeframe = z.infer<typeof TimeframeSchema>;

export const DataFreshnessStatusSchema = z.enum([
  'LIVE',
  'DELAYED',
  'HISTORICAL',
  'MARKET_CLOSED',
  'STALE',
  'CONNECTING',
  'DISCONNECTED',
  'DATA_UNAVAILABLE',
  'AUTHENTICATION_REQUIRED',
  'DEMO',
]);
export type DataFreshnessStatus = z.infer<typeof DataFreshnessStatusSchema>;

export const MarketSessionPhaseSchema = z.enum([
  'PRE_MARKET',
  'OPEN',
  'LATE_SESSION_RESTRICTED',
  'AFTER_HOURS',
  'CLOSED',
  'HOLIDAY',
]);
export type MarketSessionPhase = z.infer<typeof MarketSessionPhaseSchema>;

export const CandleSchema = z.object({
  time: z.number().int(), // UTC epoch seconds
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number().nonnegative().nullable(),
  isClosed: z.boolean().default(true),
});
export type Candle = z.infer<typeof CandleSchema>;

export const MarketQuoteSchema = z.object({
  symbol: ExtendedIndexSymbolSchema,
  exchange: ExchangeSchema,
  ltp: z.number(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  prevClose: z.number(),
  change: z.number(),
  changePct: z.number(),
  volume: z.number().nullable(),
  timestampUtc: z.string(),
  sourceLabel: z.string(),
  freshness: DataFreshnessStatusSchema,
  isSimulated: z.boolean(),
});
export type MarketQuote = z.infer<typeof MarketQuoteSchema>;

export const OptionTypeSchema = z.enum(['CE', 'PE']);
export type OptionType = z.infer<typeof OptionTypeSchema>;

export const InstrumentMetadataSchema = z.object({
  exchange: ExchangeSchema,
  tradingSymbol: z.string(),
  instrumentToken: z.string(),
  underlying: IndexSymbolSchema,
  strike: z.number().nullable(),
  expiry: z.string().nullable(),
  optionType: z.enum(['CE', 'PE', 'FUT', 'IDX']),
  lotSize: z.number().int().positive(),
  tickSize: z.number().positive(),
  verified: z.boolean(),
  provider: z.string(),
});
export type InstrumentMetadata = z.infer<typeof InstrumentMetadataSchema>;

export const OptionGreeksSchema = z.object({
  delta: z.number(),
  gamma: z.number(),
  theta: z.number(),
  vega: z.number(),
});
export type OptionGreeks = z.infer<typeof OptionGreeksSchema>;

export const OptionContractQuoteSchema = z.object({
  tradingSymbol: z.string(),
  instrumentToken: z.string(),
  exchange: ExchangeSchema,
  optionType: OptionTypeSchema,
  strike: z.number(),
  expiry: z.string(),
  lotSize: z.number().int().positive(),
  ltp: z.number().nonnegative(),
  bid: z.number().nonnegative(),
  ask: z.number().nonnegative(),
  spread: z.number().nonnegative(),
  volume: z.number().nonnegative(),
  oi: z.number().nonnegative(),
  oiChange: z.number(),
  iv: z.number().nonnegative(),
  greeks: OptionGreeksSchema,
  liquidityScore: z.number().min(0).max(100),
  verified: z.boolean(),
  isSimulated: z.boolean(),
});
export type OptionContractQuote = z.infer<typeof OptionContractQuoteSchema>;

export const OptionChainRowSchema = z.object({
  strike: z.number(),
  expiry: z.string(),
  callMoneyness: z.enum(['ITM', 'ATM', 'OTM']),
  putMoneyness: z.enum(['ITM', 'ATM', 'OTM']),
  ce: OptionContractQuoteSchema.nullable(),
  pe: OptionContractQuoteSchema.nullable(),
});
export type OptionChainRow = z.infer<typeof OptionChainRowSchema>;

export const OptionChainSnapshotSchema = z.object({
  index: IndexSymbolSchema,
  spotPrice: z.number(),
  atmStrike: z.number(),
  expiry: z.string(),
  availableExpiries: z.array(z.string()),
  pcrOi: z.number().nullable(),
  pcrVolume: z.number().nullable(),
  maxPainStrike: z.number().nullable(),
  freshness: DataFreshnessStatusSchema,
  sourceLabel: z.string(),
  timestampUtc: z.string(),
  isSimulated: z.boolean(),
  rows: z.array(OptionChainRowSchema),
});
export type OptionChainSnapshot = z.infer<typeof OptionChainSnapshotSchema>;

export const GlobalMarketItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(['INDIA_INDEX', 'GLOBAL_EQUITY', 'COMMODITY_FX', 'FLOW_DATA', 'MACRO_EVENT', 'NEWS']),
  value: z.string(),
  change: z.string().nullable(),
  sentiment: z.enum(['BULLISH', 'BEARISH', 'NEUTRAL', 'CAUTION']),
  freshness: DataFreshnessStatusSchema,
  sourceLabel: z.string(),
  timestampUtc: z.string(),
  isSimulated: z.boolean(),
  contextNote: z.string(),
});
export type GlobalMarketItem = z.infer<typeof GlobalMarketItemSchema>;
