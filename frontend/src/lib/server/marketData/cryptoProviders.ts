import {
  Candle,
  GlobalInstrument,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import {
  aggregateCandlesToTimeframe,
  getMarketSessionSchedule,
  searchGlobalInstruments,
} from '@liquidity-intelligence/strategy-engine';
import {
  fetchWithRetry,
  IMarketDataProvider,
  MarketDataCapabilities,
  normalizeAndDeduplicateCandles,
  ProviderCandlesResult,
  ProviderHealthStatus,
  ProviderQuoteResult,
  TIMEFRAME_SECONDS,
} from './types';

function emptyQuoteError(
  statusCode: ProviderQuoteResult['statusCode'],
  error: string,
): ProviderQuoteResult {
  return { ok: false, statusCode, error };
}

function emptyCandleError(
  provider: string,
  statusCode: ProviderCandlesResult['statusCode'],
  error: string,
): ProviderCandlesResult {
  return {
    ok: false,
    candles: [],
    freshness: statusCode === 'RATE_LIMITED' ? 'STALE' : 'DATA_UNAVAILABLE',
    isDelayed: false,
    provider,
    statusCode,
    error,
  };
}

/**
 * Official Coinbase Exchange Public Market Data API (zero subscription needed).
 * Endpoints:
 * - GET https://api.exchange.coinbase.com/products/{pair}/ticker
 * - GET https://api.exchange.coinbase.com/products/{pair}/stats
 * - GET https://api.exchange.coinbase.com/products/{pair}/candles?granularity={60|300|900|3600|21600|86400}
 */
export class CoinbasePublicProvider implements IMarketDataProvider {
  readonly providerId = 'coinbase' as const;
  readonly displayName = 'Coinbase Exchange Public API';
  private readonly fetchFn: typeof fetch;
  private lastSuccessUtc: string | null = null;
  private lastError: string | null = null;
  private lastLatencyMs: number | null = null;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchFn = fetchImpl;
  }

  getCapabilities(): MarketDataCapabilities {
    return {
      assetClasses: ['CRYPTO'],
      supportsStreaming: false,
      isRealtimeOnFreeTier: true,
      requiresApiKey: false,
      supportedTimeframes: ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w', '1M'],
    };
  }

  async searchInstruments(query: string) {
    return searchGlobalInstruments(query, 'CRYPTO').filter((i) =>
      Boolean(i.providerSymbols.coinbase),
    );
  }

  async getInstrument(id: string) {
    return (await this.searchInstruments('')).find((i) => i.id === id);
  }

  async getMarketStatus(instrument: GlobalInstrument) {
    return getMarketSessionSchedule(instrument.region);
  }

  async getOptionChain() {
    return null;
  }

  async getQuote(instrument: GlobalInstrument): Promise<ProviderQuoteResult> {
    const pair = instrument.providerSymbols.coinbase;
    if (!pair) {
      return emptyQuoteError('UNAVAILABLE', `Coinbase does not map ${instrument.symbol}.`);
    }
    const t0 = Date.now();
    try {
      const [tickRes, statsRes] = await Promise.all([
        fetchWithRetry(
          `https://api.exchange.coinbase.com/products/${encodeURIComponent(pair)}/ticker`,
          { headers: { Accept: 'application/json', 'User-Agent': 'LiquidityIntelligence/4.0' } },
          this.fetchFn,
        ),
        fetchWithRetry(
          `https://api.exchange.coinbase.com/products/${encodeURIComponent(pair)}/stats`,
          { headers: { Accept: 'application/json', 'User-Agent': 'LiquidityIntelligence/4.0' } },
          this.fetchFn,
        ),
      ]);

      if (tickRes.status === 429) {
        this.lastError = 'Coinbase rate limited (429)';
        return emptyQuoteError('RATE_LIMITED', this.lastError);
      }
      if (!tickRes.ok) {
        this.lastError = `Coinbase ticker HTTP ${tickRes.status}`;
        return emptyQuoteError('UNAVAILABLE', this.lastError);
      }

      const tick = (await tickRes.json()) as {
        price?: string;
        volume?: string;
        time?: string;
      };
      const stats = statsRes.ok
        ? ((await statsRes.json()) as { open?: string; high?: string; low?: string })
        : {};

      const ltp = Number(tick.price);
      if (!Number.isFinite(ltp) || ltp <= 0) {
        return emptyQuoteError('UNAVAILABLE', 'Coinbase returned invalid price.');
      }

      const open = Number(stats.open) || ltp;
      const high = Number(stats.high) || ltp;
      const low = Number(stats.low) || ltp;
      const change = Number((ltp - open).toFixed(instrument.tickSize < 0.01 ? 4 : 2));
      const changePct = open > 0 ? Number((((ltp - open) / open) * 100).toFixed(2)) : 0;
      const nowIso = new Date().toISOString();
      this.lastSuccessUtc = nowIso;
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;

      return {
        ok: true,
        statusCode: 'OK',
        quote: {
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          provider: this.displayName,
          exchange: 'COINBASE',
          assetClass: 'CRYPTO',
          currency: instrument.currency,
          ltp,
          open,
          high,
          low,
          prevClose: open,
          change,
          changePct,
          volume: Number(tick.volume) || null,
          timestampUtc: tick.time ?? nowIso,
          freshness: 'LIVE',
          isDelayed: false,
          marketSession: 'OPEN',
          isSimulated: false,
        },
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Coinbase network failure';
      return emptyQuoteError('UNAVAILABLE', this.lastError);
    }
  }

  async getQuotes(instruments: GlobalInstrument[]) {
    const entries = await Promise.all(
      instruments.map(async (inst) => [inst.id, await this.getQuote(inst)] as const),
    );
    return Object.fromEntries(entries);
  }

  async getHistoricalCandles(
    instrument: GlobalInstrument,
    timeframe: Timeframe,
    count = 140,
  ): Promise<ProviderCandlesResult> {
    const pair = instrument.providerSymbols.coinbase;
    if (!pair) {
      return emptyCandleError(
        this.displayName,
        'UNAVAILABLE',
        `Coinbase does not support ${instrument.symbol}.`,
      );
    }

    // Native Coinbase granularities: 60, 300, 900, 3600, 21600, 86400
    const granularityMap: Record<Timeframe, number> = {
      '1m': 60,
      '3m': 60,
      '5m': 300,
      '15m': 900,
      '30m': 900,
      '1h': 3600,
      '2h': 3600,
      '4h': 3600,
      '1d': 86400,
      '1w': 86400,
      '1M': 86400,
    };
    const nativeGran = granularityMap[timeframe] ?? 300;
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.exchange.coinbase.com/products/${encodeURIComponent(pair)}/candles?granularity=${nativeGran}`,
        { headers: { Accept: 'application/json', 'User-Agent': 'LiquidityIntelligence/4.0' } },
        this.fetchFn,
      );
      if (res.status === 429) {
        return emptyCandleError(this.displayName, 'RATE_LIMITED', 'Coinbase rate limit');
      }
      if (!res.ok) {
        return emptyCandleError(
          this.displayName,
          'UNAVAILABLE',
          `Coinbase candles HTTP ${res.status}`,
        );
      }
      const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
      if (!Array.isArray(rows) || rows.length === 0) {
        return emptyCandleError(this.displayName, 'UNAVAILABLE', 'Coinbase returned empty candles');
      }

      const raw: Candle[] = rows.map(([ts, low, high, open, close, volume]) => ({
        time: ts,
        open: Number(open),
        high: Number(high),
        low: Number(low),
        close: Number(close),
        volume: Number(volume),
        isClosed: true,
      }));
      let candles = normalizeAndDeduplicateCandles(raw);
      const targetSec = TIMEFRAME_SECONDS[timeframe];
      if (targetSec > nativeGran) {
        candles = aggregateCandlesToTimeframe(candles, targetSec);
      }
      candles = candles.slice(-count);
      this.lastSuccessUtc = new Date().toISOString();
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;

      return {
        ok: true,
        candles,
        freshness: 'LIVE',
        isDelayed: false,
        provider: this.displayName,
        statusCode: 'OK',
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Coinbase candles failed';
      return emptyCandleError(this.displayName, 'UNAVAILABLE', this.lastError);
    }
  }

  async getProviderHealth(): Promise<ProviderHealthStatus> {
    return {
      providerId: this.providerId,
      name: this.displayName,
      regions: ['CRYPTO'],
      status: this.lastSuccessUtc ? 'CONNECTED' : this.lastError ? 'UNAVAILABLE' : 'CONNECTED',
      requiresApiKey: false,
      configured: true,
      lastSuccessUtc: this.lastSuccessUtc,
      lastError: this.lastError,
      latencyMs: this.lastLatencyMs,
    };
  }
}

/**
 * Official Kraken Public REST API (redundancy for Coinbase, supports USD & USDT pairs globally).
 */
export class KrakenPublicProvider implements IMarketDataProvider {
  readonly providerId = 'kraken' as const;
  readonly displayName = 'Kraken Public Market API';
  private readonly fetchFn: typeof fetch;
  private lastSuccessUtc: string | null = null;
  private lastError: string | null = null;
  private lastLatencyMs: number | null = null;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchFn = fetchImpl;
  }

  getCapabilities(): MarketDataCapabilities {
    return {
      assetClasses: ['CRYPTO'],
      supportsStreaming: false,
      isRealtimeOnFreeTier: true,
      requiresApiKey: false,
      supportedTimeframes: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'],
    };
  }

  async searchInstruments(query: string) {
    return searchGlobalInstruments(query, 'CRYPTO').filter((i) =>
      Boolean(i.providerSymbols.kraken),
    );
  }

  async getInstrument(id: string) {
    return (await this.searchInstruments('')).find((i) => i.id === id);
  }

  async getMarketStatus(instrument: GlobalInstrument) {
    return getMarketSessionSchedule(instrument.region);
  }

  async getOptionChain() {
    return null;
  }

  async getQuote(instrument: GlobalInstrument): Promise<ProviderQuoteResult> {
    const pair = instrument.providerSymbols.kraken;
    if (!pair) return emptyQuoteError('UNAVAILABLE', `Kraken does not map ${instrument.symbol}.`);
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(pair)}`,
        {},
        this.fetchFn,
      );
      if (!res.ok) return emptyQuoteError('UNAVAILABLE', `Kraken HTTP ${res.status}`);
      const json = (await res.json()) as {
        error?: string[];
        result?: Record<
          string,
          { c?: [string, string]; h?: [string, string]; l?: [string, string]; o?: string; v?: [string, string] }
        >;
      };
      if (json.error?.length) {
        return emptyQuoteError('UNAVAILABLE', json.error.join('; '));
      }
      const entry = json.result ? Object.values(json.result)[0] : undefined;
      const ltp = Number(entry?.c?.[0]);
      if (!Number.isFinite(ltp) || ltp <= 0) {
        return emptyQuoteError('UNAVAILABLE', 'Kraken ticker invalid');
      }
      const open = Number(entry?.o) || ltp;
      const high = Number(entry?.h?.[1] ?? entry?.h?.[0]) || ltp;
      const low = Number(entry?.l?.[1] ?? entry?.l?.[0]) || ltp;
      const change = Number((ltp - open).toFixed(instrument.tickSize < 0.01 ? 4 : 2));
      const changePct = open > 0 ? Number((((ltp - open) / open) * 100).toFixed(2)) : 0;
      const nowIso = new Date().toISOString();
      this.lastSuccessUtc = nowIso;
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;

      return {
        ok: true,
        statusCode: 'OK',
        quote: {
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          provider: this.displayName,
          exchange: 'KRAKEN',
          assetClass: 'CRYPTO',
          currency: instrument.currency,
          ltp,
          open,
          high,
          low,
          prevClose: open,
          change,
          changePct,
          volume: Number(entry?.v?.[1]) || null,
          timestampUtc: nowIso,
          freshness: 'LIVE',
          isDelayed: false,
          marketSession: 'OPEN',
          isSimulated: false,
        },
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Kraken failure';
      return emptyQuoteError('UNAVAILABLE', this.lastError);
    }
  }

  async getQuotes(instruments: GlobalInstrument[]) {
    const entries = await Promise.all(
      instruments.map(async (inst) => [inst.id, await this.getQuote(inst)] as const),
    );
    return Object.fromEntries(entries);
  }

  async getHistoricalCandles(
    instrument: GlobalInstrument,
    timeframe: Timeframe,
    count = 140,
  ): Promise<ProviderCandlesResult> {
    const pair = instrument.providerSymbols.kraken;
    if (!pair) return emptyCandleError(this.displayName, 'UNAVAILABLE', 'Unmapped Kraken pair.');
    const intervalMap: Record<Timeframe, number> = {
      '1m': 1,
      '3m': 1,
      '5m': 5,
      '15m': 15,
      '30m': 30,
      '1h': 60,
      '2h': 60,
      '4h': 240,
      '1d': 1440,
      '1w': 10080,
      '1M': 10080,
    };
    const intervalMin = intervalMap[timeframe] ?? 5;
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(pair)}&interval=${intervalMin}`,
        {},
        this.fetchFn,
      );
      if (!res.ok) return emptyCandleError(this.displayName, 'UNAVAILABLE', `Kraken HTTP ${res.status}`);
      const json = (await res.json()) as {
        error?: string[];
        result?: Record<string, Array<[number, string, string, string, string, string, string, number]>>;
      };
      if (json.error?.length || !json.result) {
        return emptyCandleError(this.displayName, 'UNAVAILABLE', json.error?.join('; ') || 'No result');
      }
      const key = Object.keys(json.result).find((k) => k !== 'last');
      const rows = key ? json.result[key] : [];
      if (!Array.isArray(rows) || rows.length === 0) {
        return emptyCandleError(this.displayName, 'UNAVAILABLE', 'Empty Kraken OHLC');
      }
      const raw: Candle[] = rows.map((row) => ({
        time: Number(row[0]),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[6]),
        isClosed: true,
      }));
      let candles = normalizeAndDeduplicateCandles(raw);
      const targetSec = TIMEFRAME_SECONDS[timeframe];
      if (targetSec > intervalMin * 60) {
        candles = aggregateCandlesToTimeframe(candles, targetSec);
      }
      this.lastSuccessUtc = new Date().toISOString();
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;
      return {
        ok: true,
        candles: candles.slice(-count),
        freshness: 'LIVE',
        isDelayed: false,
        provider: this.displayName,
        statusCode: 'OK',
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Kraken OHLC error';
      return emptyCandleError(this.displayName, 'UNAVAILABLE', this.lastError);
    }
  }

  async getProviderHealth(): Promise<ProviderHealthStatus> {
    return {
      providerId: this.providerId,
      name: this.displayName,
      regions: ['CRYPTO'],
      status: this.lastError ? 'UNAVAILABLE' : 'CONNECTED',
      requiresApiKey: false,
      configured: true,
      lastSuccessUtc: this.lastSuccessUtc,
      lastError: this.lastError,
      latencyMs: this.lastLatencyMs,
    };
  }
}

/**
 * Official Binance Public Spot Market API (auto-detects HTTP 451 region blocks gracefully).
 */
export class BinancePublicProvider implements IMarketDataProvider {
  readonly providerId = 'binance' as const;
  readonly displayName = 'Binance Public Spot API';
  private readonly fetchFn: typeof fetch;
  private lastSuccessUtc: string | null = null;
  private lastError: string | null = null;
  private lastLatencyMs: number | null = null;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchFn = fetchImpl;
  }

  getCapabilities(): MarketDataCapabilities {
    return {
      assetClasses: ['CRYPTO'],
      supportsStreaming: false,
      isRealtimeOnFreeTier: true,
      requiresApiKey: false,
      supportedTimeframes: ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w', '1M'],
    };
  }

  async searchInstruments(query: string) {
    return searchGlobalInstruments(query, 'CRYPTO').filter((i) =>
      Boolean(i.providerSymbols.binance),
    );
  }

  async getInstrument(id: string) {
    return (await this.searchInstruments('')).find((i) => i.id === id);
  }

  async getMarketStatus(instrument: GlobalInstrument) {
    return getMarketSessionSchedule(instrument.region);
  }

  async getOptionChain() {
    return null;
  }

  async getQuote(instrument: GlobalInstrument): Promise<ProviderQuoteResult> {
    const sym = instrument.providerSymbols.binance;
    if (!sym) return emptyQuoteError('UNAVAILABLE', `Binance does not map ${instrument.symbol}.`);
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(sym)}`,
        {},
        this.fetchFn,
      );
      if (res.status === 451) {
        this.lastError = 'Binance API unavailable in server region (HTTP 451).';
        return emptyQuoteError('UNAVAILABLE', this.lastError);
      }
      if (!res.ok) return emptyQuoteError('UNAVAILABLE', `Binance HTTP ${res.status}`);
      const d = (await res.json()) as {
        lastPrice?: string;
        openPrice?: string;
        highPrice?: string;
        lowPrice?: string;
        prevClosePrice?: string;
        priceChange?: string;
        priceChangePercent?: string;
        volume?: string;
      };
      const ltp = Number(d.lastPrice);
      if (!Number.isFinite(ltp) || ltp <= 0) {
        return emptyQuoteError('UNAVAILABLE', 'Binance invalid ticker');
      }
      const nowIso = new Date().toISOString();
      this.lastSuccessUtc = nowIso;
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;
      return {
        ok: true,
        statusCode: 'OK',
        quote: {
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          provider: this.displayName,
          exchange: 'BINANCE',
          assetClass: 'CRYPTO',
          currency: instrument.currency,
          ltp,
          open: Number(d.openPrice) || ltp,
          high: Number(d.highPrice) || ltp,
          low: Number(d.lowPrice) || ltp,
          prevClose: Number(d.prevClosePrice) || ltp,
          change: Number(d.priceChange) || 0,
          changePct: Number(d.priceChangePercent) || 0,
          volume: Number(d.volume) || null,
          timestampUtc: nowIso,
          freshness: 'LIVE',
          isDelayed: false,
          marketSession: 'OPEN',
          isSimulated: false,
        },
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Binance failure';
      return emptyQuoteError('UNAVAILABLE', this.lastError);
    }
  }

  async getQuotes(instruments: GlobalInstrument[]) {
    const entries = await Promise.all(
      instruments.map(async (inst) => [inst.id, await this.getQuote(inst)] as const),
    );
    return Object.fromEntries(entries);
  }

  async getHistoricalCandles(
    instrument: GlobalInstrument,
    timeframe: Timeframe,
    count = 140,
  ): Promise<ProviderCandlesResult> {
    const sym = instrument.providerSymbols.binance;
    if (!sym) return emptyCandleError(this.displayName, 'UNAVAILABLE', 'Unmapped Binance symbol');
    const tfMap: Record<Timeframe, string> = {
      '1m': '1m',
      '3m': '3m',
      '5m': '5m',
      '15m': '15m',
      '30m': '30m',
      '1h': '1h',
      '2h': '2h',
      '4h': '4h',
      '1d': '1d',
      '1w': '1w',
      '1M': '1M',
    };
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=${tfMap[timeframe]}&limit=${count}`,
        {},
        this.fetchFn,
      );
      if (res.status === 451) {
        this.lastError = 'Binance API unavailable in server region (HTTP 451).';
        return emptyCandleError(this.displayName, 'UNAVAILABLE', this.lastError);
      }
      if (!res.ok) return emptyCandleError(this.displayName, 'UNAVAILABLE', `Binance HTTP ${res.status}`);
      const rows = (await res.json()) as Array<[number, string, string, string, string, string, number]>;
      const raw: Candle[] = rows.map((r) => ({
        time: Math.floor(r[0] / 1000),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
        isClosed: true,
      }));
      this.lastSuccessUtc = new Date().toISOString();
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;
      return {
        ok: true,
        candles: normalizeAndDeduplicateCandles(raw),
        freshness: 'LIVE',
        isDelayed: false,
        provider: this.displayName,
        statusCode: 'OK',
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Binance klines failure';
      return emptyCandleError(this.displayName, 'UNAVAILABLE', this.lastError);
    }
  }

  async getProviderHealth(): Promise<ProviderHealthStatus> {
    return {
      providerId: this.providerId,
      name: this.displayName,
      regions: ['CRYPTO'],
      status: this.lastError ? 'UNAVAILABLE' : 'CONNECTED',
      requiresApiKey: false,
      configured: true,
      lastSuccessUtc: this.lastSuccessUtc,
      lastError: this.lastError,
      latencyMs: this.lastLatencyMs,
    };
  }
}
