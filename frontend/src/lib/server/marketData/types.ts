import {
  AssetClass,
  Candle,
  GlobalInstrument,
  GlobalQuote,
  MarketRegion,
  MarketSessionSchedule,
  OptionChainSnapshot,
  Timeframe,
} from '@liquidity-intelligence/shared-types';

export type MarketDataProviderId =
  | 'coinbase'
  | 'kraken'
  | 'binance'
  | 'twelvedata'
  | 'finnhub'
  | 'alphavantage'
  | 'groww'
  | 'angel_one';

export type ProviderHealthCode =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'NOT_CONFIGURED'
  | 'AUTHENTICATION_REQUIRED'
  | 'RATE_LIMITED'
  | 'STALE'
  | 'UNAVAILABLE';

export interface ProviderHealthStatus {
  providerId: MarketDataProviderId;
  name: string;
  regions: Exclude<MarketRegion, 'AUTO'>[];
  status: ProviderHealthCode;
  requiresApiKey: boolean;
  configured: boolean;
  lastSuccessUtc: string | null;
  lastError: string | null;
  latencyMs: number | null;
}

export interface MarketDataCapabilities {
  assetClasses: AssetClass[];
  supportsStreaming: boolean;
  isRealtimeOnFreeTier: boolean;
  requiresApiKey: boolean;
  supportedTimeframes: Timeframe[];
}

export interface ProviderQuoteResult {
  ok: boolean;
  quote?: GlobalQuote;
  statusCode: 'OK' | ProviderHealthCode;
  error?: string;
}

export interface ProviderCandlesResult {
  ok: boolean;
  candles: Candle[];
  freshness: GlobalQuote['freshness'];
  isDelayed: boolean;
  provider: string;
  statusCode: 'OK' | ProviderHealthCode;
  error?: string;
}

export interface IMarketDataProvider {
  readonly providerId: MarketDataProviderId;
  readonly displayName: string;
  getCapabilities(): MarketDataCapabilities;
  searchInstruments(query: string): Promise<GlobalInstrument[]>;
  getInstrument(id: string): Promise<GlobalInstrument | undefined>;
  getQuote(instrument: GlobalInstrument): Promise<ProviderQuoteResult>;
  getQuotes(instruments: GlobalInstrument[]): Promise<Record<string, ProviderQuoteResult>>;
  getHistoricalCandles(
    instrument: GlobalInstrument,
    timeframe: Timeframe,
    count?: number,
  ): Promise<ProviderCandlesResult>;
  getMarketStatus(
    instrument: GlobalInstrument,
  ): Promise<MarketSessionSchedule>;
  getOptionChain(instrument: GlobalInstrument): Promise<OptionChainSnapshot | null>;
  getProviderHealth(): Promise<ProviderHealthStatus>;
}

export function normalizeAndDeduplicateCandles(raw: Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const c of raw) {
    if (
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close)
    ) {
      continue;
    }
    byTime.set(Math.floor(c.time), { ...c, time: Math.floor(c.time) });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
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

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
  retries = 1,
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        cache: 'no-store',
        ...init,
        signal: init.signal ?? AbortSignal.timeout(6500),
      });
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Provider network request failed');
}
