import {
  GlobalInstrument,
  GlobalQuote,
  MarketRegion,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import {
  getGlobalInstrumentById,
  getMarketSessionSchedule,
} from '@liquidity-intelligence/strategy-engine';
import { getBrokerAdapter } from '../brokers/registry';
import {
  BinancePublicProvider,
  CoinbasePublicProvider,
  KrakenPublicProvider,
} from './cryptoProviders';
import { FinnhubProvider, TwelveDataProvider } from './globalProviders';
import {
  IMarketDataProvider,
  MarketDataProviderId,
  ProviderCandlesResult,
  ProviderHealthStatus,
  ProviderQuoteResult,
} from './types';

export type ProviderMode = 'STRICT_EXCHANGE' | 'AUTO_FALLBACK';

interface CacheItem<T> {
  value: T;
  expiresAt: number;
}

const globalCache = new Map<string, CacheItem<unknown>>();

function getCached<T>(key: string): T | null {
  const item = globalCache.get(key);
  if (!item || Date.now() > item.expiresAt) {
    globalCache.delete(key);
    return null;
  }
  return item.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  globalCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function createProvidersMap(fetchImpl: typeof fetch = fetch) {
  return {
    coinbase: new CoinbasePublicProvider(fetchImpl),
    kraken: new KrakenPublicProvider(fetchImpl),
    binance: new BinancePublicProvider(fetchImpl),
    twelvedata: new TwelveDataProvider(undefined, fetchImpl),
    finnhub: new FinnhubProvider(undefined, fetchImpl),
  };
}

export function getProviderChainForInstrument(
  instrument: GlobalInstrument,
  preferredExchange?: string,
  providerMode: ProviderMode = preferredExchange ? 'STRICT_EXCHANGE' : 'AUTO_FALLBACK',
): MarketDataProviderId[] {
  const pref = preferredExchange?.toLowerCase();
  const singleOrFallback = (primary: MarketDataProviderId, fallbacks: MarketDataProviderId[]) =>
    providerMode === 'STRICT_EXCHANGE' ? [primary] : [primary, ...fallbacks];

  if (instrument.region === 'CRYPTO') {
    if (pref === 'kraken' && instrument.providerSymbols.kraken) {
      return singleOrFallback('kraken', ['coinbase', 'binance']);
    }
    if (pref === 'binance' && instrument.providerSymbols.binance) {
      return singleOrFallback('binance', ['kraken']);
    }
    if (pref === 'coinbase' && instrument.providerSymbols.coinbase) {
      return singleOrFallback('coinbase', ['kraken', 'twelvedata']);
    }
    if (instrument.symbol.endsWith('USDT')) {
      return singleOrFallback('binance', ['kraken']);
    }
    return singleOrFallback('coinbase', ['kraken', 'twelvedata']);
  }
  if (instrument.region === 'INDIA') {
    if (pref === 'angel_one' || pref === 'nse' || pref === 'bse') {
      return singleOrFallback('angel_one', ['groww', 'twelvedata']);
    }
    if (pref === 'groww') {
      return singleOrFallback('groww', ['angel_one', 'twelvedata']);
    }
    if (instrument.assetClass === 'INDIAN_INDEX' || instrument.assetClass === 'INDIAN_FNO') {
      return ['angel_one', 'groww', 'twelvedata'];
    }
    return ['angel_one', 'twelvedata', 'groww'];
  }
  if (instrument.assetClass === 'MCX_FUTURES') {
    return ['angel_one'];
  }
  if (instrument.region === 'USA') {
    if (pref === 'finnhub') return singleOrFallback('finnhub', ['twelvedata']);
    if (pref === 'twelvedata') return singleOrFallback('twelvedata', ['finnhub']);
    return ['twelvedata', 'finnhub'];
  }
  return ['twelvedata', 'finnhub'];
}

async function fetchIndianBrokerQuote(
  brokerId: 'groww' | 'angel_one',
  instrument: GlobalInstrument,
): Promise<ProviderQuoteResult> {
  if (instrument.symbol !== 'NIFTY 50' && instrument.symbol !== 'SENSEX') {
    return {
      ok: false,
      statusCode: 'UNAVAILABLE',
      error: `${brokerId} index quote lookup currently maps NIFTY 50 & SENSEX (configure credentials).`,
    };
  }
  const adapter = getBrokerAdapter(brokerId);
  const session = await adapter.validateSession();
  if (!session.valid) {
    return {
      ok: false,
      statusCode: 'AUTHENTICATION_REQUIRED',
      error: session.reason ?? `${brokerId} credentials missing or session expired.`,
    };
  }
  const q = await adapter.getQuote(instrument.symbol);
  if (!q) {
    return {
      ok: false,
      statusCode: 'UNAVAILABLE',
      error: `${brokerId} returned no quote for ${instrument.symbol}.`,
    };
  }
  const sched = getMarketSessionSchedule('INDIA');
  return {
    ok: true,
    statusCode: 'OK',
    quote: {
      instrumentId: instrument.id,
      symbol: instrument.symbol,
      name: instrument.name,
      provider: q.sourceLabel,
      exchange: q.exchange,
      assetClass: instrument.assetClass,
      currency: instrument.currency,
      ltp: q.ltp,
      open: q.open,
      high: q.high,
      low: q.low,
      prevClose: q.prevClose,
      change: q.change,
      changePct: q.changePct,
      volume: q.volume,
      timestampUtc: q.timestampUtc,
      freshness: sched.isOpen ? 'LIVE' : 'MARKET_CLOSED',
      isDelayed: false,
      marketSession: sched.phase,
      isSimulated: false,
    },
  };
}

export async function fetchGlobalQuoteWithFallback(
  instrumentOrId: GlobalInstrument | string,
  fetchImpl?: typeof fetch,
  preferredExchange?: string,
  providerMode: ProviderMode = preferredExchange ? 'STRICT_EXCHANGE' : 'AUTO_FALLBACK',
): Promise<ProviderQuoteResult> {
  const instrument =
    typeof instrumentOrId === 'string'
      ? getGlobalInstrumentById(instrumentOrId)
      : instrumentOrId;
  if (!instrument) {
    return { ok: false, statusCode: 'UNAVAILABLE', error: 'Unknown instrument identifier.' };
  }

  const exchKey = preferredExchange?.toUpperCase() || instrument.exchange;
  const cacheKey = `quote:${providerMode}:${exchKey}:${instrument.id}`;
  if (!fetchImpl) {
    const cached = getCached<ProviderQuoteResult>(cacheKey);
    if (cached) return cached;
  }

  const providers = createProvidersMap(fetchImpl);
  const chain = getProviderChainForInstrument(instrument, preferredExchange, providerMode);
  const errors: string[] = [];
  let sawAuthRequired = false;

  for (const pid of chain) {
    if (pid === 'groww' || pid === 'angel_one') {
      const res = await fetchIndianBrokerQuote(pid, instrument);
      if (res.ok) {
        if (!fetchImpl) setCached(cacheKey, res, 1500);
        return res;
      }
      if (res.statusCode === 'AUTHENTICATION_REQUIRED') sawAuthRequired = true;
      if (res.error) errors.push(`${pid}: ${res.error}`);
      continue;
    }

    const adapter: IMarketDataProvider | undefined = providers[pid as keyof typeof providers];
    if (!adapter || !instrument.providerSymbols[pid]) continue;
    const res = await adapter.getQuote(instrument);
    if (res.ok) {
      if (!fetchImpl) setCached(cacheKey, res, 1500);
      return res;
    }
    if (res.statusCode === 'AUTHENTICATION_REQUIRED') sawAuthRequired = true;
    if (res.error) errors.push(`${pid}: ${res.error}`);
  }

  return {
    ok: false,
    statusCode: sawAuthRequired ? 'AUTHENTICATION_REQUIRED' : 'UNAVAILABLE',
    error: errors.join(' | ') || `No connected provider returned data for ${instrument.symbol}.`,
  };
}

export async function fetchGlobalCandlesWithFallback(
  instrumentOrId: GlobalInstrument | string,
  timeframe: Timeframe,
  count = 140,
  fetchImpl?: typeof fetch,
  preferredExchange?: string,
  providerMode: ProviderMode = preferredExchange ? 'STRICT_EXCHANGE' : 'AUTO_FALLBACK',
): Promise<ProviderCandlesResult> {
  const instrument =
    typeof instrumentOrId === 'string'
      ? getGlobalInstrumentById(instrumentOrId)
      : instrumentOrId;
  if (!instrument) {
    return {
      ok: false,
      candles: [],
      freshness: 'DATA_UNAVAILABLE',
      isDelayed: false,
      provider: 'Router',
      statusCode: 'UNAVAILABLE',
      error: 'Unknown instrument identifier.',
    };
  }

  const exchKey = preferredExchange?.toUpperCase() || instrument.exchange;
  const isLongHistory = timeframe === '1d' || timeframe === '1w' || timeframe === '1M';
  const candleTtlMs = isLongHistory ? 30_000 : 4_000;
  const cacheKey = `candles:${providerMode}:${exchKey}:${instrument.id}:${timeframe}:${count}`;
  if (!fetchImpl) {
    const cached = getCached<ProviderCandlesResult>(cacheKey);
    if (cached) return cached;
  }

  const providers = createProvidersMap(fetchImpl);
  const chain = getProviderChainForInstrument(instrument, preferredExchange, providerMode);
  const errors: string[] = [];
  let sawAuthRequired = false;

  for (const pid of chain) {
    if (pid === 'angel_one' && (instrument.symbol === 'NIFTY 50' || instrument.symbol === 'SENSEX')) {
      const adapter = getBrokerAdapter('angel_one');
      const session = await adapter.validateSession();
      if (!session.valid) {
        sawAuthRequired = true;
        errors.push(`angel_one: ${session.reason ?? 'Not connected'}`);
        continue;
      }
      const c = await adapter.getCandles(instrument.symbol, timeframe, count);
      if (c.length > 0) {
        const out: ProviderCandlesResult = {
          ok: true,
          candles: c,
          freshness: getMarketSessionSchedule('INDIA').isOpen ? 'LIVE' : 'HISTORICAL',
          isDelayed: false,
          provider: 'Angel One SmartAPI',
          statusCode: 'OK',
        };
        if (!fetchImpl) setCached(cacheKey, out, candleTtlMs);
        return out;
      }
      errors.push(`angel_one: No historical bars returned for ${instrument.symbol}`);
      continue;
    }

    const adapter: IMarketDataProvider | undefined = providers[pid as keyof typeof providers];
    if (!adapter || !instrument.providerSymbols[pid]) continue;
    const res = await adapter.getHistoricalCandles(instrument, timeframe, count);
    if (res.ok && res.candles.length > 0) {
      if (!fetchImpl) setCached(cacheKey, res, candleTtlMs);
      return res;
    }
    if (res.statusCode === 'AUTHENTICATION_REQUIRED') sawAuthRequired = true;
    if (res.error) errors.push(`${pid}: ${res.error}`);
  }

  return {
    ok: false,
    candles: [],
    freshness: sawAuthRequired ? 'AUTHENTICATION_REQUIRED' : 'DATA_UNAVAILABLE',
    isDelayed: false,
    provider: 'None Connected',
    statusCode: sawAuthRequired ? 'AUTHENTICATION_REQUIRED' : 'UNAVAILABLE',
    error: errors.join(' | ') || `No candle feed available for ${instrument.symbol}.`,
  };
}

export async function getAllMarketDataProviderHealth(
  fetchImpl?: typeof fetch,
): Promise<{
  providers: ProviderHealthStatus[];
  availabilityByRegion: Record<Exclude<MarketRegion, 'AUTO'>, boolean>;
}> {
  const providers = createProvidersMap(fetchImpl);
  const [cb, kr, bn, td, fh, growwStatus, angelStatus] = await Promise.all([
    providers.coinbase.getProviderHealth(),
    providers.kraken.getProviderHealth(),
    providers.binance.getProviderHealth(),
    providers.twelvedata.getProviderHealth(),
    providers.finnhub.getProviderHealth(),
    getBrokerAdapter('groww').getStatus(),
    getBrokerAdapter('angel_one').getStatus(),
  ]);

  const indianBrokerStatuses: ProviderHealthStatus[] = [
    {
      providerId: 'groww',
      name: 'Groww Trading API',
      regions: ['INDIA'],
      status: growwStatus.status === 'CONNECTED' ? 'CONNECTED' : 'NOT_CONFIGURED',
      requiresApiKey: true,
      configured: growwStatus.status === 'CONNECTED',
      lastSuccessUtc: growwStatus.lastSyncUtc,
      lastError: growwStatus.status === 'CONNECTED' ? null : growwStatus.notes,
      latencyMs: null,
    },
    {
      providerId: 'angel_one',
      name: 'Angel One SmartAPI',
      regions: ['INDIA', 'COMMODITIES'],
      status: angelStatus.status === 'CONNECTED' ? 'CONNECTED' : 'NOT_CONFIGURED',
      requiresApiKey: true,
      configured: angelStatus.status === 'CONNECTED',
      lastSuccessUtc: angelStatus.lastSyncUtc,
      lastError: angelStatus.status === 'CONNECTED' ? null : angelStatus.notes,
      latencyMs: null,
    },
  ];

  const all = [cb, kr, bn, td, fh, ...indianBrokerStatuses];
  const tdOk = td.status === 'CONNECTED';
  const fhOk = fh.status === 'CONNECTED';
  const indiaOk =
    growwStatus.status === 'CONNECTED' || angelStatus.status === 'CONNECTED' || tdOk;

  return {
    providers: all,
    availabilityByRegion: {
      INDIA: indiaOk,
      USA: tdOk || fhOk,
      FOREX: tdOk || fhOk,
      COMMODITIES: tdOk || angelStatus.status === 'CONNECTED',
      CRYPTO: true,
      GLOBAL_INDICES: tdOk || fhOk,
    },
  };
}

export type { GlobalQuote };
