import { z } from 'zod';
import {
  CandleSchema,
  DataFreshnessStatusSchema,
  MarketSessionPhaseSchema,
  TimeframeSchema,
} from './market.js';
import { ChartOverlayLevelSchema } from './strategy.js';

export const MarketRegionSchema = z.enum([
  'AUTO',
  'INDIA',
  'USA',
  'FOREX',
  'COMMODITIES',
  'CRYPTO',
  'GLOBAL_INDICES',
]);
export type MarketRegion = z.infer<typeof MarketRegionSchema>;

export const AssetClassSchema = z.enum([
  'INDIAN_INDEX',
  'INDIAN_EQUITY',
  'INDIAN_FNO',
  'US_INDEX',
  'US_EQUITY',
  'US_ETF',
  'FOREX',
  'COMMODITY_SPOT',
  'MCX_FUTURES',
  'CRYPTO',
  'GLOBAL_INDEX',
]);
export type AssetClass = z.infer<typeof AssetClassSchema>;

export const CurrencyCodeSchema = z.enum([
  'INR',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'HKD',
  'CNY',
  'KRW',
  'USDT',
  'POINTS',
]);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const GlobalInstrumentSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  region: z.enum(['INDIA', 'USA', 'FOREX', 'COMMODITIES', 'CRYPTO', 'GLOBAL_INDICES']),
  assetClass: AssetClassSchema,
  exchange: z.string(),
  currency: CurrencyCodeSchema,
  contractType: z.enum(['INDEX', 'EQUITY', 'ETF', 'SPOT_FX', 'SPOT_CFD', 'FUTURES', 'CRYPTO_PAIR', 'FNO']),
  supportsOptions: z.boolean().default(false),
  supportsBrokerExecution: z.array(z.string()).default([]),
  hasReliableVolume: z.boolean().default(true),
  tickSize: z.number().positive(),
  lotSize: z.number().int().positive().default(1),
  providerSymbols: z.record(z.string(), z.string()),
});

export type ChangeMethodology = 'ROLLING_24H' | 'DAILY_CANDLE_UTC' | 'PREV_SESSION_CLOSE';

export interface GlobalInstrument {
  id: string;
  symbol: string;
  name: string;
  region: Exclude<MarketRegion, 'AUTO'>;
  assetClass: AssetClass;
  exchange: string;
  currency: CurrencyCode;
  baseCurrency?: string;
  quoteCurrency?: string;
  pricePrecision?: number;
  tradingViewSymbol?: string;
  contractType: 'INDEX' | 'EQUITY' | 'ETF' | 'SPOT_FX' | 'SPOT_CFD' | 'FUTURES' | 'CRYPTO_PAIR' | 'FNO';
  supportsOptions: boolean;
  supportsBrokerExecution: string[];
  hasReliableVolume: boolean;
  tickSize: number;
  lotSize: number;
  providerSymbols: Record<string, string>;
}

export interface MarketSessionSchedule {
  region: Exclude<MarketRegion, 'AUTO'>;
  exchange: string;
  timezone: string;
  phase: z.infer<typeof MarketSessionPhaseSchema>;
  isOpen: boolean;
  isDstActive: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  localTimeFormatted: string;
  istTimeFormatted: string;
  nextChangeUtc: string | null;
  nextChangeLabel: string;
  note: string;
}

export interface GlobalQuote {
  instrumentId: string;
  symbol: string;
  name: string;
  provider: string;
  exchange: string;
  assetClass: AssetClass;
  currency: CurrencyCode;
  ltp: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  dailyOpenUtc?: number | null;
  change: number;
  changePct: number;
  changeMethodology?: ChangeMethodology;
  priceType?: 'LAST_TRADE' | 'MIDPOINT' | 'DELAYED_QUOTE';
  referenceTimestampUtc?: string | null;
  volume: number | null;
  timestampUtc: string;
  freshness: z.infer<typeof DataFreshnessStatusSchema>;
  isDelayed: boolean;
  marketSession: z.infer<typeof MarketSessionPhaseSchema>;
  isSimulated: false;
}

export const GlobalCandleResponseSchema = z.object({
  instrumentId: z.string(),
  symbol: z.string(),
  provider: z.string(),
  exchange: z.string(),
  assetClass: AssetClassSchema,
  currency: CurrencyCodeSchema,
  timeframe: TimeframeSchema,
  freshness: DataFreshnessStatusSchema,
  isDelayed: z.boolean(),
  marketSession: MarketSessionPhaseSchema,
  timestampUtc: z.string(),
  candles: z.array(CandleSchema),
});

export interface WatchlistItemConfig {
  instrumentId: string;
  group: Exclude<MarketRegion, 'AUTO'>;
  favorite: boolean;
  order: number;
}

export const ChartDrawingSchema = z.object({
  id: z.string(),
  instrumentId: z.string(),
  timeframe: TimeframeSchema,
  kind: z.enum(['HORIZONTAL', 'ENTRY', 'STOP_LOSS', 'TARGET', 'SUPPORT', 'RESISTANCE', 'TRENDLINE', 'RECTANGLE', 'FIB']),
  label: z.string(),
  price: z.number(),
  price2: z.number().nullable().optional(),
  time1: z.number().nullable().optional(),
  time2: z.number().nullable().optional(),
  color: z.string().default('#06b6d4'),
  createdAtUtc: z.string(),
});
export type ChartDrawing = z.infer<typeof ChartDrawingSchema>;

export const GlobalSignalStateSchema = z.enum([
  'BUY_CE',
  'BUY_PE',
  'BULLISH',
  'BEARISH',
  'NEUTRAL',
  'LONG_SETUP',
  'SHORT_SETUP',
  'WAIT',
  'NO_TRADE',
  'EXIT_CONDITION',
  'PARTIAL_EXIT',
]);
export type GlobalSignalState = z.infer<typeof GlobalSignalStateSchema>;

export interface GlobalSignalAnalysis {
  instrumentId: string;
  symbol: string;
  exchange: string;
  assetClass: AssetClass;
  currency: CurrencyCode;
  currentPrice: number | null;
  state: GlobalSignalState;
  direction: 'UP' | 'DOWN' | 'UNCERTAIN';
  higherTimeframe: z.infer<typeof TimeframeSchema>;
  higherTimeframeBias: 'UP' | 'DOWN' | 'UNCERTAIN';
  lowerTimeframeConfirmation: boolean;
  entryCondition: string;
  stopLossLevel: number | null;
  targetLevels: number[];
  riskRewardRatio: number | null;
  supportingIndicators: string[];
  conflictingIndicators: string[];
  invalidationCondition: string;
  setupLifecycle: 'POTENTIAL' | 'CONFIRMED' | 'PENDING' | 'NO_SETUP';
  dataSource: string;
  freshness: z.infer<typeof DataFreshnessStatusSchema>;
  marketSession: z.infer<typeof MarketSessionPhaseSchema>;
  holdingGuidance: string;
  isAnalysisOnly: boolean;
  overlays: z.infer<typeof ChartOverlayLevelSchema>[];
}
