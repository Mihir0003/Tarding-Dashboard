import { Candle, GlobalInstrument, Timeframe } from '@liquidity-intelligence/shared-types';
import {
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
} from './types';

/**
 * Twelve Data Official REST API (US equities/indices, Forex, Commodities, Global Indices).
 * Free Basic tier provides delayed/rate-limited data unless TWELVE_DATA_REALTIME=true.
 */
export class TwelveDataProvider implements IMarketDataProvider {
  readonly providerId = 'twelvedata' as const;
  readonly displayName = 'Twelve Data API';
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private lastSuccessUtc: string | null = null;
  private lastError: string | null = null;
  private lastLatencyMs: number | null = null;

  constructor(apiKey?: string, fetchImpl: typeof fetch = fetch) {
    this.apiKey = apiKey ?? process.env.TWELVE_DATA_API_KEY?.trim() ?? '';
    this.fetchFn = fetchImpl;
  }

  getCapabilities(): MarketDataCapabilities {
    return {
      assetClasses: ['US_INDEX', 'US_EQUITY', 'US_ETF', 'FOREX', 'COMMODITY_SPOT', 'GLOBAL_INDEX', 'INDIAN_EQUITY'],
      supportsStreaming: false,
      isRealtimeOnFreeTier: process.env.TWELVE_DATA_REALTIME === 'true',
      requiresApiKey: true,
      supportedTimeframes: ['1m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w', '1M'],
    };
  }

  async searchInstruments(query: string) {
    return searchGlobalInstruments(query).filter((i) => Boolean(i.providerSymbols.twelvedata));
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
    if (!this.apiKey) {
      return {
        ok: false,
        statusCode: 'AUTHENTICATION_REQUIRED',
        error: 'TWELVE_DATA_API_KEY is not configured in server environment.',
      };
    }
    const sym = instrument.providerSymbols.twelvedata;
    if (!sym) {
      return {
        ok: false,
        statusCode: 'UNAVAILABLE',
        error: `Twelve Data symbol not mapped for ${instrument.symbol}.`,
      };
    }
    const sched = getMarketSessionSchedule(instrument.region);
    const isRealtime = process.env.TWELVE_DATA_REALTIME === 'true';
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(sym)}&apikey=${encodeURIComponent(this.apiKey)}`,
        {},
        this.fetchFn,
      );
      if (res.status === 429) {
        this.lastError = 'Twelve Data rate limited (429)';
        return { ok: false, statusCode: 'RATE_LIMITED', error: this.lastError };
      }
      const d = (await res.json()) as {
        code?: number;
        message?: string;
        close?: string;
        open?: string;
        high?: string;
        low?: string;
        previous_close?: string;
        change?: string;
        percent_change?: string;
        volume?: string;
        datetime?: string;
      };
      if (!res.ok || d.code || !d.close) {
        this.lastError = d.message ?? `Twelve Data HTTP ${res.status}`;
        return { ok: false, statusCode: 'UNAVAILABLE', error: this.lastError };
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
          exchange: instrument.exchange,
          assetClass: instrument.assetClass,
          currency: instrument.currency,
          ltp: Number(d.close),
          open: Number(d.open) || Number(d.close),
          high: Number(d.high) || Number(d.close),
          low: Number(d.low) || Number(d.close),
          prevClose: Number(d.previous_close) || Number(d.close),
          change: Number(d.change) || 0,
          changePct: Number(d.percent_change) || 0,
          volume: d.volume ? Number(d.volume) : null,
          timestampUtc: nowIso,
          freshness: !sched.isOpen ? 'MARKET_CLOSED' : isRealtime ? 'LIVE' : 'DELAYED',
          isDelayed: !isRealtime,
          marketSession: sched.phase,
          isSimulated: false,
        },
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Twelve Data failure';
      return { ok: false, statusCode: 'UNAVAILABLE', error: this.lastError };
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
    if (!this.apiKey) {
      return {
        ok: false,
        candles: [],
        freshness: 'AUTHENTICATION_REQUIRED',
        isDelayed: false,
        provider: this.displayName,
        statusCode: 'AUTHENTICATION_REQUIRED',
        error: 'TWELVE_DATA_API_KEY is not configured.',
      };
    }
    const sym = instrument.providerSymbols.twelvedata;
    if (!sym) {
      return {
        ok: false,
        candles: [],
        freshness: 'DATA_UNAVAILABLE',
        isDelayed: false,
        provider: this.displayName,
        statusCode: 'UNAVAILABLE',
        error: `Twelve Data symbol unavailable for ${instrument.symbol}.`,
      };
    }
    const intervalMap: Record<Timeframe, string> = {
      '1m': '1min',
      '3m': '1min',
      '5m': '5min',
      '15m': '15min',
      '30m': '30min',
      '1h': '1h',
      '2h': '2h',
      '4h': '4h',
      '1d': '1day',
      '1w': '1week',
      '1M': '1month',
    };
    const isRealtime = process.env.TWELVE_DATA_REALTIME === 'true';
    const sched = getMarketSessionSchedule(instrument.region);
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(sym)}&interval=${intervalMap[timeframe]}&outputsize=${count}&apikey=${encodeURIComponent(this.apiKey)}`,
        {},
        this.fetchFn,
      );
      const d = (await res.json()) as {
        status?: string;
        message?: string;
        values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
      };
      if (!res.ok || d.status === 'error' || !Array.isArray(d.values)) {
        this.lastError = d.message ?? `Twelve Data HTTP ${res.status}`;
        return {
          ok: false,
          candles: [],
          freshness: res.status === 429 ? 'STALE' : 'DATA_UNAVAILABLE',
          isDelayed: !isRealtime,
          provider: this.displayName,
          statusCode: res.status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE',
          error: this.lastError,
        };
      }
      const raw: Candle[] = d.values.map((v) => ({
        time: Math.floor(new Date(v.datetime).getTime() / 1000),
        open: Number(v.open),
        high: Number(v.high),
        low: Number(v.low),
        close: Number(v.close),
        volume: v.volume ? Number(v.volume) : null,
        isClosed: true,
      }));
      this.lastSuccessUtc = new Date().toISOString();
      this.lastError = null;
      this.lastLatencyMs = Date.now() - t0;
      return {
        ok: true,
        candles: normalizeAndDeduplicateCandles(raw),
        freshness: !sched.isOpen ? 'HISTORICAL' : isRealtime ? 'LIVE' : 'DELAYED',
        isDelayed: !isRealtime,
        provider: this.displayName,
        statusCode: 'OK',
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Twelve Data candle failure';
      return {
        ok: false,
        candles: [],
        freshness: 'DATA_UNAVAILABLE',
        isDelayed: false,
        provider: this.displayName,
        statusCode: 'UNAVAILABLE',
        error: this.lastError,
      };
    }
  }

  async getProviderHealth(): Promise<ProviderHealthStatus> {
    return {
      providerId: this.providerId,
      name: this.displayName,
      regions: ['USA', 'FOREX', 'COMMODITIES', 'GLOBAL_INDICES', 'INDIA'],
      status: !this.apiKey
        ? 'NOT_CONFIGURED'
        : this.lastError
          ? 'UNAVAILABLE'
          : 'CONNECTED',
      requiresApiKey: true,
      configured: Boolean(this.apiKey),
      lastSuccessUtc: this.lastSuccessUtc,
      lastError: this.lastError,
      latencyMs: this.lastLatencyMs,
    };
  }
}

/**
 * Finnhub Official REST API (US equities/ETFs fallback + live market news).
 */
export class FinnhubProvider implements IMarketDataProvider {
  readonly providerId = 'finnhub' as const;
  readonly displayName = 'Finnhub Market Data API';
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private lastSuccessUtc: string | null = null;
  private lastError: string | null = null;
  private lastLatencyMs: number | null = null;

  constructor(apiKey?: string, fetchImpl: typeof fetch = fetch) {
    this.apiKey = apiKey ?? process.env.FINNHUB_API_KEY?.trim() ?? '';
    this.fetchFn = fetchImpl;
  }

  getCapabilities(): MarketDataCapabilities {
    return {
      assetClasses: ['US_EQUITY', 'US_ETF', 'US_INDEX', 'FOREX', 'GLOBAL_INDEX'],
      supportsStreaming: false,
      isRealtimeOnFreeTier: false,
      requiresApiKey: true,
      supportedTimeframes: ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'],
    };
  }

  async searchInstruments(query: string) {
    return searchGlobalInstruments(query).filter((i) => Boolean(i.providerSymbols.finnhub));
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
    if (!this.apiKey) {
      return {
        ok: false,
        statusCode: 'AUTHENTICATION_REQUIRED',
        error: 'FINNHUB_API_KEY is not configured.',
      };
    }
    const sym = instrument.providerSymbols.finnhub;
    if (!sym) {
      return {
        ok: false,
        statusCode: 'UNAVAILABLE',
        error: `Finnhub does not map ${instrument.symbol}.`,
      };
    }
    const sched = getMarketSessionSchedule(instrument.region);
    const t0 = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(this.apiKey)}`,
        {},
        this.fetchFn,
      );
      if (res.status === 429) {
        return { ok: false, statusCode: 'RATE_LIMITED', error: 'Finnhub rate limit (429)' };
      }
      const d = (await res.json()) as {
        c?: number;
        d?: number;
        dp?: number;
        h?: number;
        l?: number;
        o?: number;
        pc?: number;
      };
      if (!res.ok || !d.c || d.c <= 0) {
        return { ok: false, statusCode: 'UNAVAILABLE', error: `Finnhub HTTP ${res.status}` };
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
          exchange: instrument.exchange,
          assetClass: instrument.assetClass,
          currency: instrument.currency,
          ltp: d.c,
          open: d.o ?? d.c,
          high: d.h ?? d.c,
          low: d.l ?? d.c,
          prevClose: d.pc ?? d.c,
          change: d.d ?? 0,
          changePct: d.dp ?? 0,
          volume: null,
          timestampUtc: nowIso,
          freshness: sched.isOpen ? 'DELAYED' : 'MARKET_CLOSED',
          isDelayed: true,
          marketSession: sched.phase,
          isSimulated: false,
        },
      };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Finnhub failure';
      return { ok: false, statusCode: 'UNAVAILABLE', error: this.lastError };
    }
  }

  async getQuotes(instruments: GlobalInstrument[]) {
    const entries = await Promise.all(
      instruments.map(async (inst) => [inst.id, await this.getQuote(inst)] as const),
    );
    return Object.fromEntries(entries);
  }

  async getHistoricalCandles(instrument: GlobalInstrument): Promise<ProviderCandlesResult> {
    if (!this.apiKey) {
      return {
        ok: false,
        candles: [],
        freshness: 'AUTHENTICATION_REQUIRED',
        isDelayed: true,
        provider: this.displayName,
        statusCode: 'AUTHENTICATION_REQUIRED',
        error: 'FINNHUB_API_KEY not configured.',
      };
    }
    return {
      ok: false,
      candles: [],
      freshness: 'DATA_UNAVAILABLE',
      isDelayed: true,
      provider: this.displayName,
      statusCode: 'UNAVAILABLE',
      error: `Finnhub candle tier unavailable for ${instrument.symbol}. Configure Twelve Data for historical bars.`,
    };
  }

  async getProviderHealth(): Promise<ProviderHealthStatus> {
    return {
      providerId: this.providerId,
      name: this.displayName,
      regions: ['USA', 'FOREX', 'GLOBAL_INDICES'],
      status: !this.apiKey ? 'NOT_CONFIGURED' : this.lastError ? 'UNAVAILABLE' : 'CONNECTED',
      requiresApiKey: true,
      configured: Boolean(this.apiKey),
      lastSuccessUtc: this.lastSuccessUtc,
      lastError: this.lastError,
      latencyMs: this.lastLatencyMs,
    };
  }
}
