import crypto from 'node:crypto';
import {
  BrokerAccountSummary,
  BrokerConnectionStatus,
  Candle,
  IndexSymbol,
  InstrumentMetadata,
  MarketQuote,
  OptionChainSnapshot,
  OptionContractQuote,
  OrderTicket,
  PositionRecord,
} from '@liquidity-intelligence/shared-types';
import { getServerState } from '../store';
import {
  clearVaultedBrokerCredentials,
  computeNextIstResetUtc,
  getVaultedBrokerCredentials,
  isBrokerStatusConnected,
  maskAccountId,
  setVaultedBrokerCredentials,
} from './credentialVault';
import {
  BrokerAccountProfile,
  BrokerCapabilities,
  BrokerOrderResult,
  IBrokerAdapter,
} from './types';

export const GROWW_API_BASE = 'https://api.groww.in';
export const GROWW_INSTRUMENT_CSV_URL =
  'https://growwapi-assets.groww.in/instruments/instrument.csv';

export interface GrowwConfig {
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  staticIp?: string;
  fetchImpl?: typeof fetch;
}

const growwInstrumentCache = new Map<string, { fetchedAt: number; data: InstrumentMetadata[] }>();

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses official Groww instrument.csv rows into verified F&O InstrumentMetadata
 * for NIFTY 50 (NSE FNO) and SENSEX (BSE FNO) without hardcoding lot sizes.
 */
export function parseGrowwInstrumentCsv(
  csvText: string,
  index: IndexSymbol,
): InstrumentMetadata[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const col = (names: string[]): number => {
    for (const n of names) {
      const idx = header.indexOf(n);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const iExch = col(['exchange']);
  const iSeg = col(['segment']);
  const iSym = col(['trading_symbol', 'tradingsymbol']);
  const iToken = col(['exchange_token', 'instrument_token']);
  const iRoot = col(['underlying_symbol', 'root_symbol', 'name']);
  const iExp = col(['expiry_date', 'expiry']);
  const iStrike = col(['strike_price', 'strike']);
  const iType = col(['instrument_type', 'option_type']);
  const iLot = col(['lot_size', 'lotsize']);
  const iTick = col(['tick_size', 'ticksize']);

  if (iSym < 0 || iExch < 0 || iLot < 0) return [];

  const targetExch = index === 'SENSEX' ? 'BSE' : 'NSE';
  const targetRoot = index === 'SENSEX' ? 'SENSEX' : 'NIFTY';
  const out: InstrumentMetadata[] = [];

  for (let r = 1; r < lines.length; r += 1) {
    const parts = parseCsvLine(lines[r]);
    if (parts.length < header.length) continue;
    const exch = (parts[iExch] ?? '').toUpperCase();
    const seg = iSeg >= 0 ? (parts[iSeg] ?? '').toUpperCase() : 'FNO';
    const root = iRoot >= 0 ? (parts[iRoot] ?? '').toUpperCase() : '';
    const sym = parts[iSym] ?? '';
    if (exch !== targetExch || seg !== 'FNO') continue;
    if (root && root !== targetRoot && !sym.toUpperCase().startsWith(targetRoot)) continue;
    if (!root && !sym.toUpperCase().startsWith(targetRoot)) continue;

    const rawType = iType >= 0 ? (parts[iType] ?? '').toUpperCase() : '';
    const isCe = rawType === 'CE' || sym.toUpperCase().endsWith('CE');
    const isPe = rawType === 'PE' || sym.toUpperCase().endsWith('PE');
    if (!isCe && !isPe) continue;

    const strike = iStrike >= 0 ? Number(parts[iStrike]) : NaN;
    const lotSize = Number(parts[iLot]);
    const tickSize = iTick >= 0 ? Number(parts[iTick]) : 0.05;
    if (!Number.isFinite(lotSize) || lotSize <= 0) continue;

    out.push({
      exchange: index === 'SENSEX' ? 'BFO' : 'NFO',
      tradingSymbol: sym,
      instrumentToken: (iToken >= 0 ? parts[iToken] : sym) || sym,
      underlying: index,
      strike: Number.isFinite(strike) ? strike : null,
      expiry: (iExp >= 0 ? parts[iExp] : null) || null,
      optionType: isCe ? 'CE' : 'PE',
      lotSize,
      tickSize: Number.isFinite(tickSize) && tickSize > 0 ? tickSize : 0.05,
      verified: true,
      provider: 'Groww Official Instrument CSV',
    });
  }

  return out;
}

/**
 * Official Groww Trade API v1 adapter.
 * Verified endpoints (https://groww.in/trade-api/docs):
 * - POST https://api.groww.in/v1/token/api/access (checksum / TOTP token exchange)
 * - GET  https://groww.in/v1/user/detail
 * - GET  https://api.groww.in/v1/margins/detail/user
 * - GET  https://api.groww.in/v1/live-data/quote
 * - GET  https://api.groww.in/v1/option-chain/exchange/{exchange}/underlying/{underlying}
 * - GET  https://api.groww.in/v1/portfolio/positions
 * - GET  https://api.groww.in/v1/order/list
 * - GET  https://api.groww.in/v1/order/detail/{groww_order_id}
 * - POST https://api.groww.in/v1/order/create
 * - POST https://api.groww.in/v1/order/modify
 * - POST https://api.groww.in/v1/order/cancel
 */
export class GrowwBrokerAdapter implements IBrokerAdapter {
  readonly brokerId = 'groww' as const;
  private apiKey: string;
  private apiSecret: string;
  private accessToken: string;
  private staticIp: string;
  private readonly fetchFn: typeof fetch;
  private readonly useRuntimeVault: boolean;

  constructor(cfg: GrowwConfig = {}) {
    const hasExplicitCfg =
      cfg.apiKey !== undefined ||
      cfg.apiSecret !== undefined ||
      cfg.accessToken !== undefined ||
      cfg.staticIp !== undefined;
    this.useRuntimeVault = !hasExplicitCfg;
    const vaulted = this.useRuntimeVault ? getVaultedBrokerCredentials('groww') : null;
    this.apiKey = cfg.apiKey ?? vaulted?.apiKey ?? process.env.GROWW_API_KEY ?? '';
    this.apiSecret = cfg.apiSecret ?? vaulted?.apiSecret ?? process.env.GROWW_API_SECRET ?? '';
    this.accessToken =
      cfg.accessToken ?? vaulted?.accessToken ?? process.env.GROWW_ACCESS_TOKEN ?? '';
    this.staticIp = cfg.staticIp ?? vaulted?.staticIp ?? process.env.GROWW_STATIC_IP ?? '';
    this.fetchFn = cfg.fetchImpl ?? fetch;
  }

  getCapabilities(): BrokerCapabilities {
    return {
      supportsLiveQuotes: true,
      supportsHistoricalCandles: false,
      supportsOptionChain: true,
      supportsNativeStopLoss: true,
      supportsTrailingStop: false,
      supportsOrderModify: true,
      supportsPartialExit: true,
      notes:
        'Groww Trade API v1 supports quotes, option chain + Greeks, instrument CSV, funds, positions, orders, SL/SL-M modify, and cancel. Historical F&O candles and broker-native trailing stops remain unsupported natively.',
    };
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-API-VERSION': '1.0',
      Authorization: `Bearer ${this.accessToken}`,
    };
  }

  private isConfigured(): boolean {
    return Boolean(this.accessToken || this.apiKey);
  }

  async exchangeApiKeyForToken(overrides?: {
    apiKey?: string;
    apiSecret?: string;
    totp?: string;
  }): Promise<{ ok: boolean; reason?: string }> {
    const key = overrides?.apiKey ?? this.apiKey;
    const secret = overrides?.apiSecret ?? this.apiSecret;
    const totp = overrides?.totp;
    if (!key) {
      return { ok: false, reason: 'GROWW_API_KEY is missing.' };
    }
    try {
      const bodyPayload: Record<string, string> = {};
      if (secret) {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const checksum = crypto
          .createHash('sha256')
          .update(`${secret}${timestamp}`)
          .digest('hex');
        bodyPayload.key_type = 'approval';
        bodyPayload.checksum = checksum;
        bodyPayload.timestamp = timestamp;
      } else if (totp) {
        bodyPayload.key_type = 'totp';
        bodyPayload.totp = totp;
      }

      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/token/api/access`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-API-VERSION': '1.0',
          Authorization: `Bearer ${key}`,
        },
        body: Object.keys(bodyPayload).length > 0 ? JSON.stringify(bodyPayload) : undefined,
        signal: AbortSignal.timeout(7000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        access_token?: string;
        payload?: { token?: string; access_token?: string };
        error?: { message?: string };
        message?: string;
      };
      if (!res.ok) {
        return {
          ok: false,
          reason:
            data.error?.message ??
            data.message ??
            `Groww token exchange HTTP ${res.status}`,
        };
      }
      const tok = data.token ?? data.access_token ?? data.payload?.token ?? data.payload?.access_token;
      if (!tok) {
        return { ok: false, reason: 'Groww token endpoint succeeded without access token.' };
      }
      this.apiKey = key;
      this.accessToken = tok;
      if (this.useRuntimeVault) {
        setVaultedBrokerCredentials('groww', {
          apiKey: key,
          accessToken: tok,
          staticIp: this.staticIp || undefined,
          sessionExpiryUtc: computeNextIstResetUtc(6, 0),
          lastVerifiedAtUtc: new Date().toISOString(),
          lastError: null,
        });
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'Network error exchanging Groww API key.',
      };
    }
  }

  async connectWithCredentials(params: {
    apiKey?: string;
    apiSecret?: string;
    totp?: string;
    accessToken?: string;
    staticIp?: string;
  }): Promise<{ ok: boolean; status: BrokerConnectionStatus; reason?: string }> {
    if (params.apiKey) this.apiKey = params.apiKey.trim();
    if (params.apiSecret) this.apiSecret = params.apiSecret.trim();
    if (params.accessToken) this.accessToken = params.accessToken.trim();
    if (params.staticIp) this.staticIp = params.staticIp.trim();

    if (!this.accessToken && this.apiKey) {
      const exch = await this.exchangeApiKeyForToken({
        apiKey: this.apiKey,
        apiSecret: this.apiSecret || undefined,
        totp: params.totp,
      });
      if (!exch.ok) {
        return {
          ok: false,
          status: 'AUTHENTICATION_REQUIRED',
          reason: exch.reason,
        };
      }
    }

    const session = await this.validateSession();
    if (!session.valid) {
      return {
        ok: false,
        status: session.status ?? 'CONNECTION_FAILED',
        reason: session.reason,
      };
    }

    const profile = await this.getAccountProfile();
    if (this.useRuntimeVault) {
      setVaultedBrokerCredentials('groww', {
        apiKey: this.apiKey || undefined,
        accessToken: this.accessToken,
        clientCode: profile.clientId ?? undefined,
        accountIdentifierMasked: maskAccountId(profile.clientId) ?? undefined,
        staticIp: this.staticIp || undefined,
        sessionExpiryUtc: session.expiresAtUtc ?? computeNextIstResetUtc(6, 0),
        lastVerifiedAtUtc: new Date().toISOString(),
        lastError: null,
      });
    }

    const staticOk = Boolean(this.staticIp || process.env.GROWW_STATIC_IP);
    const liveReady = staticOk && process.env.LIVE_TRADING_ENABLED === 'true';
    return {
      ok: true,
      status: liveReady ? 'CONNECTED_TRADING' : 'CONNECTED_READ_ONLY',
    };
  }

  disconnect(): void {
    this.accessToken = '';
    if (this.useRuntimeVault) {
      clearVaultedBrokerCredentials('groww');
    }
  }

  async getAccountProfile(): Promise<BrokerAccountProfile> {
    if (!this.accessToken) {
      return { clientId: null, name: null, segments: [] };
    }
    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/user/detail`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return { clientId: null, name: null, segments: ['FNO'] };
      }
      const json = (await res.json()) as {
        payload?: { ucc?: string; client_id?: string; name?: string };
      };
      return {
        clientId: json.payload?.ucc ?? json.payload?.client_id ?? null,
        name: json.payload?.name ?? null,
        segments: ['CASH', 'FNO'],
      };
    } catch {
      return { clientId: null, name: null, segments: ['FNO'] };
    }
  }

  async getStatus(): Promise<BrokerAccountSummary> {
    const state = getServerState();
    const vaulted = this.useRuntimeVault ? getVaultedBrokerCredentials('groww') : null;
    const configured = this.isConfigured();
    const staticIpConfigured = Boolean(
      this.staticIp || vaulted?.staticIp || process.env.GROWW_STATIC_IP,
    );

    let funds = 0;
    let marginUsed = 0;
    let availableMargin = 0;
    let status: BrokerConnectionStatus = 'NOT_CONNECTED';
    let lastError: string | null = null;
    let accountIdentifierMasked = vaulted?.accountIdentifierMasked ?? null;
    let sessionExpiryUtc: string | null = vaulted?.sessionExpiryUtc ?? null;
    let lastSyncUtc: string | null = null;
    let note =
      'NOT_CONNECTED — configure official GROWW_API_KEY / GROWW_ACCESS_TOKEN via Groww Trade API Settings (daily token resets at 06:00 IST).';

    if (!configured) {
      status = 'CONFIGURATION_REQUIRED';
    } else if (!this.accessToken && this.apiKey && !this.apiSecret) {
      status = 'AUTHENTICATION_REQUIRED';
      note =
        'GROWW_API_KEY is present, but daily Groww Access Token or Checksum/TOTP exchange has not been completed.';
    } else {
      const sessionCheck = await this.validateSession();
      if (!sessionCheck.valid) {
        status = sessionCheck.status ?? 'SESSION_EXPIRED';
        lastError = sessionCheck.reason ?? 'Groww session check failed.';
        note = lastError;
      } else {
        try {
          const fundsRes = await this.getFunds();
          funds = fundsRes.availableFundsInr;
          marginUsed = fundsRes.marginUsedInr;
          availableMargin = fundsRes.availableMarginInr ?? fundsRes.availableFundsInr;
          const profile = await this.getAccountProfile();
          if (profile.clientId) {
            accountIdentifierMasked = maskAccountId(profile.clientId);
          }
          sessionExpiryUtc = sessionCheck.expiresAtUtc ?? computeNextIstResetUtc(6, 0);
          lastSyncUtc = new Date().toISOString();
          const liveEnabled = staticIpConfigured && process.env.LIVE_TRADING_ENABLED === 'true';
          status = liveEnabled ? 'CONNECTED_TRADING' : 'CONNECTED_READ_ONLY';
          note = liveEnabled
            ? 'CONNECTED_TRADING — Authenticated via official Groww Trade API v1 with static IP.'
            : !staticIpConfigured
              ? 'CONNECTED_READ_ONLY — Authenticated via Groww Trade API v1; SEBI static IP not configured for live order placement.'
              : 'CONNECTED_READ_ONLY — Authenticated via Groww Trade API v1 (LIVE_TRADING_ENABLED=false kill switch active).';
        } catch (err) {
          status = 'CONNECTION_FAILED';
          lastError = err instanceof Error ? err.message : 'Groww margin query failed.';
          note = lastError;
        }
      }
    }

    const connected = isBrokerStatusConnected(status);
    return {
      brokerId: 'groww',
      displayName: 'Groww Trading API',
      status,
      apiAccessStatus: connected
        ? 'Official Groww Trade API v1 Verified'
        : configured
          ? 'Groww Credentials Present — Session Verification Required'
          : 'Official Groww API Subscription & Credentials Required',
      accountIdentifierMasked,
      marketDataPermission: connected,
      executionPermission: status === 'CONNECTED_TRADING',
      availableFundsInr: funds,
      availableMarginInr: availableMargin,
      marginUsedInr: marginUsed,
      sessionExpiryUtc,
      lastSyncUtc,
      isActiveExecutionBroker: state.activeExecutionBroker === 'groww',
      isActiveDataProvider: state.activeMarketDataProvider === 'groww',
      isSimulated: false,
      staticIpRequired: true,
      staticIpConfigured,
      lastError,
      notes: note,
    };
  }

  async validateSession(): Promise<{
    valid: boolean;
    expiresAtUtc: string | null;
    status?: BrokerConnectionStatus;
    reason?: string;
  }> {
    if (!this.accessToken && this.apiKey && this.apiSecret) {
      await this.exchangeApiKeyForToken();
    }
    if (!this.accessToken) {
      return {
        valid: false,
        expiresAtUtc: null,
        status: this.apiKey ? 'AUTHENTICATION_REQUIRED' : 'CONFIGURATION_REQUIRED',
        reason: 'GROWW_ACCESS_TOKEN not configured.',
      };
    }
    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/margins/detail/user`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 429) {
        return {
          valid: false,
          expiresAtUtc: null,
          status: 'RATE_LIMITED',
          reason: 'Groww API rate limit (429) reached; retry shortly.',
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          valid: false,
          expiresAtUtc: null,
          status: 'SESSION_EXPIRED',
          reason: `Groww access token expired or unauthorized (HTTP ${res.status}; daily reset 06:00 IST).`,
        };
      }
      if (!res.ok) {
        return {
          valid: false,
          expiresAtUtc: null,
          status: 'CONNECTION_FAILED',
          reason: `Groww session check returned HTTP ${res.status}`,
        };
      }
      return {
        valid: true,
        expiresAtUtc: computeNextIstResetUtc(6, 0),
        status: 'CONNECTED_READ_ONLY',
      };
    } catch (err) {
      return {
        valid: false,
        expiresAtUtc: null,
        status: 'CONNECTION_FAILED',
        reason: err instanceof Error ? err.message : 'Network error validating Groww session.',
      };
    }
  }

  async getFunds() {
    if (!this.accessToken) {
      return { availableFundsInr: 0, availableMarginInr: 0, marginUsedInr: 0, isSimulated: false };
    }
    const res = await this.fetchFn(`${GROWW_API_BASE}/v1/margins/detail/user`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new Error(`Groww margins error: HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      payload?: {
        clear_cash?: number;
        net_margin_used?: number;
        fno_margin_details?: { option_buy_balance?: number };
      };
      clear_cash?: number;
      net_margin_used?: number;
    };
    const payload = json.payload ?? json;
    const clearCash = Number(payload.clear_cash ?? 0);
    const optBalance = Number(
      (payload as { fno_margin_details?: { option_buy_balance?: number } })?.fno_margin_details
        ?.option_buy_balance ?? clearCash,
    );
    return {
      availableFundsInr: clearCash,
      availableMarginInr: Number.isFinite(optBalance) ? optBalance : clearCash,
      marginUsedInr: Number(payload.net_margin_used ?? 0),
      isSimulated: false,
    };
  }

  async getInstruments(index: IndexSymbol): Promise<InstrumentMetadata[]> {
    const cached = growwInstrumentCache.get(index);
    if (cached && Date.now() - cached.fetchedAt < 10 * 60_000) {
      return cached.data;
    }
    try {
      const res = await this.fetchFn(GROWW_INSTRUMENT_CSV_URL, {
        headers: this.accessToken ? this.headers() : { Accept: 'text/csv' },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return [];
      const text = await res.text();
      const parsed = parseGrowwInstrumentCsv(text, index);
      if (parsed.length > 0) {
        growwInstrumentCache.set(index, { fetchedAt: Date.now(), data: parsed });
      }
      return parsed;
    } catch {
      return [];
    }
  }

  async getQuote(index: IndexSymbol): Promise<MarketQuote | null> {
    if (!this.accessToken) return null;
    const exchange = index === 'SENSEX' ? 'BSE' : 'NSE';
    const tradingSymbol = index === 'SENSEX' ? 'SENSEX' : 'NIFTY';
    try {
      const url = `${GROWW_API_BASE}/v1/live-data/quote?exchange=${exchange}&segment=CASH&trading_symbol=${tradingSymbol}`;
      const res = await this.fetchFn(url, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        payload?: {
          last_price?: number;
          ohlc?: { open?: number; high?: number; low?: number; close?: number };
          day_change?: number;
          day_change_perc?: number;
          volume?: number;
        };
      };
      const p = data.payload;
      if (!p || typeof p.last_price !== 'number') return null;
      return {
        symbol: index,
        exchange,
        ltp: p.last_price,
        open: p.ohlc?.open ?? p.last_price,
        high: p.ohlc?.high ?? p.last_price,
        low: p.ohlc?.low ?? p.last_price,
        close: p.ohlc?.close ?? p.last_price,
        prevClose: p.ohlc?.close ?? p.last_price,
        change: p.day_change ?? 0,
        changePct: p.day_change_perc ?? 0,
        volume: p.volume ?? null,
        timestampUtc: new Date().toISOString(),
        sourceLabel: 'Groww Trade API v1',
        freshness: 'LIVE',
        isSimulated: false,
      };
    } catch {
      return null;
    }
  }

  async getCandles(): Promise<Candle[]> {
    return [];
  }

  async getOptionChain(index: IndexSymbol): Promise<OptionChainSnapshot | null> {
    if (!this.accessToken) return null;
    const exchange = index === 'SENSEX' ? 'BSE' : 'NSE';
    const underlying = index === 'SENSEX' ? 'SENSEX' : 'NIFTY';
    try {
      const url = `${GROWW_API_BASE}/v1/option-chain/exchange/${exchange}/underlying/${underlying}`;
      const res = await this.fetchFn(url, {
        headers: this.headers(),
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        payload?: {
          underlying_ltp?: number;
          expiry_date?: string;
          expiry_dates?: string[];
          strikes?: Record<
            string,
            {
              CE?: Record<string, unknown>;
              PE?: Record<string, unknown>;
            }
          >;
        };
      };
      const payload = json.payload;
      if (!payload?.strikes) return null;

      const spot = Number(payload.underlying_ltp ?? 0);
      const step = index === 'SENSEX' ? 100 : 50;
      const atmStrike = spot > 0 ? Math.round(spot / step) * step : 0;
      const expiry = payload.expiry_date ?? payload.expiry_dates?.[0] ?? '';

      const mapSide = (
        strike: number,
        optType: 'CE' | 'PE',
        raw?: Record<string, unknown>,
      ): OptionContractQuote | null => {
        if (!raw) return null;
        const sym = String(raw.trading_symbol ?? '');
        if (!sym) return null;
        const ltp = Number(raw.ltp ?? 0);
        const bid = Number(raw.bid ?? ltp);
        const ask = Number(raw.ask ?? ltp);
        const oi = Number(raw.open_interest ?? raw.oi ?? 0);
        const volume = Number(raw.volume ?? 0);
        const greeksRaw = (raw.greeks as Record<string, unknown> | undefined) ?? {};
        return {
          tradingSymbol: sym,
          instrumentToken: String(raw.exchange_token ?? raw.instrument_token ?? sym),
          exchange: index === 'SENSEX' ? 'BFO' : 'NFO',
          optionType: optType,
          strike,
          expiry,
          lotSize: Math.max(1, Number(raw.lot_size ?? (index === 'SENSEX' ? 20 : 75))),
          ltp,
          bid,
          ask,
          spread: Number(Math.max(0, ask - bid).toFixed(2)),
          volume,
          oi,
          oiChange: Number(raw.oi_change ?? 0),
          iv: Number(greeksRaw.iv ?? raw.iv ?? 0),
          greeks: {
            delta: Number(greeksRaw.delta ?? 0),
            gamma: Number(greeksRaw.gamma ?? 0),
            theta: Number(greeksRaw.theta ?? 0),
            vega: Number(greeksRaw.vega ?? 0),
          },
          liquidityScore: oi > 50_000 && volume > 10_000 ? 90 : oi > 10_000 ? 60 : 30,
          verified: true,
          isSimulated: false,
        };
      };

      const rows = Object.entries(payload.strikes)
        .map(([k, v]) => {
          const strike = Number(k);
          if (!Number.isFinite(strike)) return null;
          return {
            strike,
            expiry,
            callMoneyness: (strike === atmStrike ? 'ATM' : strike < atmStrike ? 'ITM' : 'OTM') as
              | 'ATM'
              | 'ITM'
              | 'OTM',
            putMoneyness: (strike === atmStrike ? 'ATM' : strike > atmStrike ? 'ITM' : 'OTM') as
              | 'ATM'
              | 'ITM'
              | 'OTM',
            ce: mapSide(strike, 'CE', v.CE),
            pe: mapSide(strike, 'PE', v.PE),
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null)
        .sort((a, b) => a.strike - b.strike);

      const totalCeOi = rows.reduce((s, r) => s + (r.ce?.oi ?? 0), 0);
      const totalPeOi = rows.reduce((s, r) => s + (r.pe?.oi ?? 0), 0);
      const totalCeVol = rows.reduce((s, r) => s + (r.ce?.volume ?? 0), 0);
      const totalPeVol = rows.reduce((s, r) => s + (r.pe?.volume ?? 0), 0);

      return {
        index,
        spotPrice: spot,
        atmStrike,
        expiry,
        availableExpiries: payload.expiry_dates ?? (expiry ? [expiry] : []),
        pcrOi: totalCeOi > 0 ? Number((totalPeOi / totalCeOi).toFixed(2)) : null,
        pcrVolume: totalCeVol > 0 ? Number((totalPeVol / totalCeVol).toFixed(2)) : null,
        maxPainStrike: atmStrike,
        timestampUtc: new Date().toISOString(),
        sourceLabel: 'Groww Trade API v1 Option Chain',
        freshness: 'LIVE',
        isSimulated: false,
        rows,
      };
    } catch {
      return null;
    }
  }

  async getPositions(): Promise<PositionRecord[]> {
    if (!this.accessToken) return [];
    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/portfolio/positions?segment=FNO`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        payload?: {
          positions?: Array<{
            trading_symbol?: string;
            exchange?: string;
            quantity?: number;
            net_price?: number;
            credit_price?: number;
            last_price?: number;
            realised_pnl?: number;
            unrealised_pnl?: number;
            lot_size?: number;
          }>;
        };
      };
      const items = json.payload?.positions ?? [];
      return items
        .filter((item) => item.trading_symbol && (item.quantity ?? 0) !== 0)
        .map((item) => {
          const sym = item.trading_symbol!;
          const qty = Math.abs(item.quantity ?? 0);
          const avg = Number(item.net_price ?? item.credit_price ?? 0);
          const ltp = Number(item.last_price ?? avg);
          const unrealised =
            typeof item.unrealised_pnl === 'number'
              ? item.unrealised_pnl
              : Number(((ltp - avg) * qty).toFixed(2));
          return {
            positionId: `groww-${sym}`,
            brokerId: 'groww' as const,
            executionMode: 'CONFIRMED_LIVE' as const,
            strategySource: 'technical_combined' as const,
            index: sym.includes('SENSEX') ? ('SENSEX' as const) : ('NIFTY 50' as const),
            exchange: item.exchange === 'BSE' ? ('BFO' as const) : ('NFO' as const),
            tradingSymbol: sym,
            instrumentToken: sym,
            strike: 0,
            expiry: '',
            optionType: sym.endsWith('PE') ? ('PE' as const) : ('CE' as const),
            lotSize: Math.max(1, Number(item.lot_size ?? 1)),
            filledQuantity: qty,
            remainingQuantity: qty,
            averageEntryPrice: avg,
            currentMarketPrice: ltp,
            unrealizedPnlInr: unrealised,
            realizedPnlInr: Number(item.realised_pnl ?? 0),
            stopLoss: null,
            stopLossStatus: 'NONE' as const,
            target1: null,
            target2: null,
            targetStatus: 'NONE' as const,
            openedAtUtc: new Date().toISOString(),
            isSimulated: false,
          };
        });
    } catch {
      return [];
    }
  }

  async getOrders(): Promise<OrderTicket[]> {
    const localOrders = getServerState().liveOrders.filter((o) => o.brokerId === 'groww');
    if (!this.accessToken) return localOrders;
    try {
      const res = await this.fetchFn(
        `${GROWW_API_BASE}/v1/order/list?segment=FNO&page=0&page_size=50`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return localOrders;
      const json = (await res.json()) as {
        payload?: {
          order_list?: Array<{
            groww_order_id?: string;
            order_reference_id?: string;
            trading_symbol?: string;
            exchange?: string;
            transaction_type?: string;
            order_type?: string;
            product?: string;
            quantity?: number;
            price?: number;
            trigger_price?: number;
            filled_quantity?: number;
            average_fill_price?: number;
            order_status?: string;
            created_at?: string;
            remark?: string;
          }>;
        };
      };
      const items = json.payload?.order_list ?? [];
      if (items.length === 0) return localOrders;
      return items.map((row) => {
        const rawStatus = (row.order_status ?? 'OPEN').toUpperCase();
        const mappedStatus: OrderTicket['status'] =
          rawStatus === 'EXECUTED' || rawStatus === 'FILLED' || rawStatus === 'COMPLETED'
            ? 'FILLED'
            : rawStatus === 'CANCELLED'
              ? 'CANCELLED'
              : rawStatus === 'REJECTED'
                ? 'REJECTED'
                : 'OPEN';
        const sym = row.trading_symbol ?? 'NIFTY';
        return {
          orderId: row.order_reference_id ?? row.groww_order_id ?? sym,
          brokerOrderId: row.groww_order_id ?? null,
          idempotencyKey: row.order_reference_id ?? row.groww_order_id ?? sym,
          approvalHash: '',
          brokerId: 'groww',
          executionMode: 'CONFIRMED_LIVE',
          strategySource: 'technical_combined',
          index: sym.includes('SENSEX') ? 'SENSEX' : 'NIFTY 50',
          exchange: row.exchange === 'BSE' ? 'BFO' : 'NFO',
          tradingSymbol: sym,
          instrumentToken: sym,
          strike: 0,
          expiry: '',
          optionType: sym.endsWith('PE') ? 'PE' : 'CE',
          lots: 1,
          lotSize: 1,
          quantity: Math.max(1, Number(row.quantity ?? 1)),
          filledQuantity: Number(row.filled_quantity ?? 0),
          averageFillPrice:
            typeof row.average_fill_price === 'number' ? row.average_fill_price : null,
          side: row.transaction_type === 'SELL' ? 'SELL' : 'BUY',
          orderType: (row.order_type === 'LIMIT' ||
          row.order_type === 'SL' ||
          row.order_type === 'SL-M'
            ? row.order_type
            : 'MARKET') as OrderTicket['orderType'],
          limitPrice: typeof row.price === 'number' ? row.price : null,
          triggerPrice: typeof row.trigger_price === 'number' ? row.trigger_price : null,
          stopLoss: null,
          target1: null,
          target2: null,
          status: mappedStatus,
          confirmationExpiresAtUtc: new Date().toISOString(),
          createdAtUtc: row.created_at ?? new Date().toISOString(),
          updatedAtUtc: new Date().toISOString(),
          estimatedChargesInr: 0,
          rejectionReason:
            mappedStatus === 'REJECTED' ? row.remark ?? `Groww order ${rawStatus}` : null,
          checks: {
            userAuthenticated: true,
            brokerConnected: true,
            quoteFresh: true,
            instrumentVerified: true,
            riskApproved: true,
            dailyLossOk: true,
            duplicateChecked: true,
            explicitApproved: true,
            liveKillSwitchAllows: process.env.LIVE_TRADING_ENABLED === 'true',
          },
          isSimulated: false,
        };
      });
    } catch {
      return localOrders;
    }
  }

  async getTradeBook(): Promise<OrderTicket[]> {
    const orders = await this.getOrders();
    return orders.filter((o) => o.status === 'FILLED' || o.filledQuantity > 0);
  }

  async placeOrder(ticket: OrderTicket): Promise<BrokerOrderResult> {
    if (process.env.LIVE_TRADING_ENABLED !== 'true') {
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: null,
        status: 'REJECTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'LIVE_TRADING_ENABLED is false; real Groww order blocked.',
      };
    }
    if (!this.accessToken) {
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: null,
        status: 'REJECTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'GROWW_ACCESS_TOKEN missing.',
      };
    }

    const orderRefId = ticket.idempotencyKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
    const product = ticket.productType === 'MIS' ? 'MIS' : 'NRML';
    const orderType = ticket.orderType;
    const price = orderType === 'MARKET' || orderType === 'SL-M' ? 0 : ticket.limitPrice ?? 0;
    const triggerPrice =
      orderType === 'SL' || orderType === 'SL-M'
        ? ticket.triggerPrice ?? ticket.stopLoss ?? 0
        : 0;

    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/order/create`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          trading_symbol: ticket.tradingSymbol,
          quantity: ticket.quantity,
          price,
          trigger_price: triggerPrice,
          validity: ticket.validity ?? 'DAY',
          exchange: ticket.exchange === 'BFO' ? 'BSE' : 'NSE',
          segment: 'FNO',
          product,
          order_type: orderType,
          transaction_type: ticket.side,
          order_reference_id: orderRefId,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        payload?: { groww_order_id?: string; order_status?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          success: false,
          brokerOrderId: null,
          uniqueOrderId: orderRefId,
          status: 'REJECTED',
          filledQuantity: 0,
          averageFillPrice: null,
          message: json.error?.message ?? `Groww order create HTTP ${res.status}`,
        };
      }
      return {
        success: true,
        brokerOrderId: json.payload?.groww_order_id ?? null,
        uniqueOrderId: orderRefId,
        status: 'SUBMITTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'Order submitted to Groww Trade API; reconcile for final fill.',
      };
    } catch (err) {
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: orderRefId,
        status: 'UNKNOWN',
        filledQuantity: 0,
        averageFillPrice: null,
        uncertainTimeout: true,
        message:
          err instanceof Error
            ? `Network timeout/error (${err.message}). Reconcile order_reference_id=${orderRefId} before retrying.`
            : 'Uncertain network failure; reconcile before retry.',
      };
    }
  }

  async modifyOrder(
    orderId: string,
    patch: { limitPrice?: number; stopLoss?: number; quantity?: number; orderType?: OrderTicket['orderType'] },
  ): Promise<BrokerOrderResult> {
    if (!this.accessToken || process.env.LIVE_TRADING_ENABLED !== 'true') {
      return {
        success: false,
        brokerOrderId: orderId,
        uniqueOrderId: null,
        status: 'REJECTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'Groww order modification blocked while live trading is disabled or token missing.',
      };
    }
    const res = await this.fetchFn(`${GROWW_API_BASE}/v1/order/modify`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        groww_order_id: orderId,
        segment: 'FNO',
        ...(patch.orderType ? { order_type: patch.orderType } : {}),
        ...(patch.quantity ? { quantity: patch.quantity } : {}),
        ...(patch.limitPrice !== undefined ? { price: patch.limitPrice } : {}),
        ...(patch.stopLoss !== undefined ? { trigger_price: patch.stopLoss } : {}),
      }),
      signal: AbortSignal.timeout(6000),
    });
    return {
      success: res.ok,
      brokerOrderId: orderId,
      uniqueOrderId: null,
      status: res.ok ? 'OPEN' : 'REJECTED',
      filledQuantity: 0,
      averageFillPrice: null,
      message: res.ok ? 'Groww order modified.' : `Groww modify failed HTTP ${res.status}`,
    };
  }

  async cancelOrder(orderId: string): Promise<BrokerOrderResult> {
    if (!this.accessToken || process.env.LIVE_TRADING_ENABLED !== 'true') {
      return {
        success: false,
        brokerOrderId: orderId,
        uniqueOrderId: null,
        status: 'REJECTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'Groww cancel blocked while live trading is disabled or token missing.',
      };
    }
    const res = await this.fetchFn(`${GROWW_API_BASE}/v1/order/cancel`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ groww_order_id: orderId, segment: 'FNO' }),
      signal: AbortSignal.timeout(6000),
    });
    return {
      success: res.ok,
      brokerOrderId: orderId,
      uniqueOrderId: null,
      status: res.ok ? 'CANCELLED' : 'REJECTED',
      filledQuantity: 0,
      averageFillPrice: null,
      message: res.ok ? 'Groww order cancelled.' : `Groww cancel failed HTTP ${res.status}`,
    };
  }

  async reconcileOrder(order: OrderTicket): Promise<BrokerOrderResult> {
    if (!this.accessToken) {
      return {
        success: false,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: 'Cannot reconcile without active Groww session token.',
      };
    }

    // Timeout recovery: look up by order_reference_id in /v1/order/list when brokerOrderId is null
    if (!order.brokerOrderId) {
      const refClean = order.idempotencyKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
      const list = await this.getOrders().catch(() => []);
      const found = list.find(
        (item) => item.idempotencyKey === refClean || item.idempotencyKey === order.idempotencyKey,
      );
      if (found) {
        return {
          success: true,
          brokerOrderId: found.brokerOrderId,
          uniqueOrderId: order.idempotencyKey,
          status: found.status,
          filledQuantity: found.filledQuantity,
          averageFillPrice: found.averageFillPrice,
          message: `Recovered Groww order via order_reference_id: ${found.status}`,
        };
      }
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: 'Order not found in Groww order list; inspect Groww app before retrying.',
      };
    }

    try {
      const res = await this.fetchFn(
        `${GROWW_API_BASE}/v1/order/detail/${encodeURIComponent(order.brokerOrderId)}?segment=FNO`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!res.ok) {
        return {
          success: false,
          brokerOrderId: order.brokerOrderId,
          uniqueOrderId: order.idempotencyKey,
          status: 'UNKNOWN',
          filledQuantity: order.filledQuantity,
          averageFillPrice: order.averageFillPrice,
          message: `Groww reconciliation HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        payload?: { order_status?: string; filled_quantity?: number; average_fill_price?: number };
      };
      const rawStatus = (data.payload?.order_status ?? 'OPEN').toUpperCase();
      const mapped: OrderTicket['status'] =
        rawStatus === 'EXECUTED' || rawStatus === 'FILLED' || rawStatus === 'COMPLETED'
          ? 'FILLED'
          : rawStatus === 'CANCELLED'
            ? 'CANCELLED'
            : rawStatus === 'REJECTED'
              ? 'REJECTED'
              : 'OPEN';
      return {
        success: true,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: mapped,
        filledQuantity: data.payload?.filled_quantity ?? order.filledQuantity,
        averageFillPrice: data.payload?.average_fill_price ?? order.averageFillPrice,
        message: `Reconciled Groww order ${order.brokerOrderId}: ${mapped}`,
      };
    } catch (err) {
      return {
        success: false,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: err instanceof Error ? err.message : 'Groww reconciliation failed.',
      };
    }
  }
}
