import crypto from 'node:crypto';
import {
  BrokerAccountSummary,
  BrokerConnectionStatus,
  Candle,
  IndexSymbol,
  InstrumentMetadata,
  MarketQuote,
  OptionChainSnapshot,
  OrderTicket,
  PositionRecord,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import { getServerState } from '../store';
import {
  clearVaultedBrokerCredentials,
  computeNextIstResetUtc,
  extractJwtExpiryUtc,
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

export const ANGEL_ONE_BASE = 'https://apiconnect.angelone.in';
export const ANGEL_ONE_SCRIP_MASTER_URL =
  'https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json';

export interface AngelScripRecord {
  token: string;
  symbol: string;
  name: string;
  expiry: string;
  strike: string;
  lotsize: string;
  instrumenttype: string;
  exch_seg: string;
  tick_size: string;
}

/**
 * Generates RFC 6238 TOTP code from Base32 secret using Node built-in crypto.
 */
export function generateTotpCode(base32Secret: string, nowMs = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  const counter = Math.floor(nowMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

/**
 * Parses Angel One OpenAPIScripMaster JSON records into verified InstrumentMetadata
 * for NIFTY 50 (NFO OPTIDX) and SENSEX (BFO OPTIDX) contracts without hardcoding lot sizes.
 */
export function parseAngelOneDerivativeMaster(
  records: AngelScripRecord[],
  index: IndexSymbol,
): InstrumentMetadata[] {
  const targetExch = index === 'SENSEX' ? 'BFO' : 'NFO';
  const targetName = index === 'SENSEX' ? 'SENSEX' : 'NIFTY';
  const results: InstrumentMetadata[] = [];

  for (const r of records) {
    if (r.exch_seg !== targetExch || r.name !== targetName) continue;
    if (!r.instrumenttype.startsWith('OPT')) continue;
    const isCe = r.symbol.endsWith('CE');
    const isPe = r.symbol.endsWith('PE');
    if (!isCe && !isPe) continue;

    // Angel One Scrip Master stores option strikes multiplied by 100
    const rawStrike = Number(r.strike);
    const strike = rawStrike > 100_000 ? rawStrike / 100 : rawStrike;
    const lotSize = Number(r.lotsize);
    if (!Number.isFinite(lotSize) || lotSize <= 0) continue;

    results.push({
      exchange: targetExch,
      tradingSymbol: r.symbol,
      instrumentToken: r.token,
      underlying: index,
      strike,
      expiry: r.expiry || null,
      optionType: isCe ? 'CE' : 'PE',
      lotSize,
      tickSize: Number(r.tick_size) > 0 ? Number(r.tick_size) / 100 : 0.05,
      verified: true,
      provider: 'Angel One SmartAPI ScripMaster',
    });
  }

  return results;
}

export interface AngelOneConfig {
  apiKey?: string;
  clientCode?: string;
  mpin?: string;
  totpSecret?: string;
  staticIp?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Official Angel One SmartAPI adapter.
 * Verified endpoints:
 * - POST https://apiconnect.angelone.in/rest/auth/angelbroking/user/v1/loginByPassword
 * - GET  https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/getRMS
 * - POST https://apiconnect.angelone.in/rest/secure/angelbroking/market/v1/quote
 * - POST https://apiconnect.angelone.in/rest/secure/angelbroking/historical/v1/getCandleData
 * - GET  https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getPosition
 * - GET  https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getOrderBook
 * - POST https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/placeOrder
 * - POST https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/modifyOrder
 * - POST https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/cancelOrder
 * - GET  https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/details/{UniqueOrderID}
 */
export class AngelOneBrokerAdapter implements IBrokerAdapter {
  readonly brokerId = 'angel_one' as const;
  private apiKey: string;
  private clientCode: string;
  private mpin: string;
  private totpSecret: string;
  private staticIp: string;
  private accessToken: string;
  private readonly fetchFn: typeof fetch;
  private readonly useRuntimeVault: boolean;

  constructor(cfg: AngelOneConfig = {}) {
    const hasExplicitCfg =
      cfg.apiKey !== undefined ||
      cfg.clientCode !== undefined ||
      cfg.mpin !== undefined ||
      cfg.totpSecret !== undefined ||
      cfg.staticIp !== undefined ||
      cfg.accessToken !== undefined;
    this.useRuntimeVault = !hasExplicitCfg;
    const vaulted = this.useRuntimeVault ? getVaultedBrokerCredentials('angel_one') : null;
    this.apiKey = cfg.apiKey ?? vaulted?.apiKey ?? process.env.ANGEL_ONE_API_KEY ?? '';
    this.clientCode = cfg.clientCode ?? vaulted?.clientCode ?? process.env.ANGEL_ONE_CLIENT_CODE ?? '';
    this.mpin = cfg.mpin ?? process.env.ANGEL_ONE_MPIN ?? '';
    this.totpSecret = cfg.totpSecret ?? process.env.ANGEL_ONE_TOTP_SECRET ?? '';
    this.staticIp = cfg.staticIp ?? vaulted?.staticIp ?? process.env.ANGEL_ONE_STATIC_IP ?? '';
    this.accessToken =
      cfg.accessToken ?? vaulted?.accessToken ?? process.env.ANGEL_ONE_ACCESS_TOKEN ?? '';
    this.fetchFn = cfg.fetchImpl ?? fetch;
  }

  getCapabilities(): BrokerCapabilities {
    return {
      supportsLiveQuotes: true,
      supportsHistoricalCandles: true,
      supportsOptionChain: true,
      supportsNativeStopLoss: true,
      supportsTrailingStop: false,
      supportsOrderModify: true,
      supportsPartialExit: true,
      notes:
        'Angel One SmartAPI supports quotes, historical candles, ScripMaster + optionGreek chain, funds, positions, order book, trade book, modify, and cancel. Broker-native trailing stop is disabled.',
    };
  }

  async getAccountProfile(): Promise<BrokerAccountProfile> {
    if (!this.accessToken) {
      return { clientId: this.clientCode || null, name: null, segments: [] };
    }
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/user/v1/getProfile`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) {
        return { clientId: this.clientCode || null, name: null, segments: [] };
      }
      const json = (await res.json()) as {
        data?: { clientcode?: string; name?: string; exchanges?: string[] };
      };
      return {
        clientId: json.data?.clientcode ?? (this.clientCode || null),
        name: json.data?.name ?? null,
        segments: json.data?.exchanges ?? ['NFO', 'BFO'],
      };
    } catch {
      return { clientId: this.clientCode || null, name: null, segments: [] };
    }
  }

  private headers(): Record<string, string> {
    const ip = this.staticIp || '127.0.0.1';
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.accessToken}`,
      'X-PrivateKey': this.apiKey,
      'X-UserType': 'USER',
      'X-SourceID': 'WEB',
      'X-ClientLocalIP': ip,
      'X-ClientPublicIP': ip,
      'X-MACAddress': '00:00:00:00:00:00',
    };
  }

  async authenticateSession(explicitTotp?: string): Promise<{ ok: boolean; reason?: string }> {
    const totp = explicitTotp?.trim() || (this.totpSecret ? generateTotpCode(this.totpSecret) : '');
    if (!this.apiKey || !this.clientCode || !this.mpin || !totp) {
      return {
        ok: false,
        reason: 'Missing SmartAPI API key, Client Code, Trading PIN, or 6-digit TOTP.',
      };
    }
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/auth/angelbroking/user/v1/loginByPassword`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-PrivateKey': this.apiKey,
            'X-SourceID': 'WEB',
            'X-UserType': 'USER',
            'X-ClientLocalIP': this.staticIp || '127.0.0.1',
            'X-ClientPublicIP': this.staticIp || '127.0.0.1',
            'X-MACAddress': '00:00:00:00:00:00',
          },
          body: JSON.stringify({
            clientcode: this.clientCode,
            password: this.mpin,
            totp,
          }),
          signal: AbortSignal.timeout(7000),
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        status?: boolean;
        message?: string;
        errorcode?: string;
        data?: { jwtToken?: string };
      };
      if (!res.ok || !json.status || !json.data?.jwtToken) {
        return {
          ok: false,
          reason: json.message ?? `Angel One SmartAPI login HTTP ${res.status}`,
        };
      }
      this.accessToken = json.data.jwtToken;
      if (this.useRuntimeVault) {
        // Store encrypted JWT session token ONLY — never persist raw MPIN or TOTP secret on disk
        setVaultedBrokerCredentials('angel_one', {
          apiKey: this.apiKey,
          clientCode: this.clientCode,
          accountIdentifierMasked: maskAccountId(this.clientCode) ?? undefined,
          accessToken: this.accessToken,
          staticIp: this.staticIp || undefined,
          sessionExpiryUtc:
            extractJwtExpiryUtc(this.accessToken) ?? computeNextIstResetUtc(5, 30),
          lastVerifiedAtUtc: new Date().toISOString(),
          lastError: null,
        });
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'Network error connecting to SmartAPI.',
      };
    }
  }

  async connectWithCredentials(params: {
    apiKey?: string;
    clientCode?: string;
    mpin?: string;
    totp?: string;
    totpSecret?: string;
    accessToken?: string;
    staticIp?: string;
  }): Promise<{ ok: boolean; status: BrokerConnectionStatus; reason?: string }> {
    if (params.apiKey) this.apiKey = params.apiKey.trim();
    if (params.clientCode) this.clientCode = params.clientCode.trim().toUpperCase();
    if (params.mpin) this.mpin = params.mpin.trim();
    if (params.totpSecret) this.totpSecret = params.totpSecret.trim();
    if (params.accessToken) this.accessToken = params.accessToken.trim();
    if (params.staticIp) this.staticIp = params.staticIp.trim();

    if (!this.accessToken || params.totp || (this.mpin && (this.totpSecret || params.totp))) {
      if (params.totp || this.totpSecret) {
        const authRes = await this.authenticateSession(params.totp);
        if (!authRes.ok) {
          return {
            ok: false,
            status: 'AUTHENTICATION_REQUIRED',
            reason: authRes.reason,
          };
        }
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
      setVaultedBrokerCredentials('angel_one', {
        apiKey: this.apiKey,
        clientCode: profile.clientId ?? this.clientCode,
        accountIdentifierMasked: maskAccountId(profile.clientId ?? this.clientCode) ?? undefined,
        accessToken: this.accessToken,
        staticIp: this.staticIp || undefined,
        sessionExpiryUtc:
          session.expiresAtUtc ??
          extractJwtExpiryUtc(this.accessToken) ??
          computeNextIstResetUtc(5, 30),
        lastVerifiedAtUtc: new Date().toISOString(),
        lastError: null,
      });
    }

    const staticOk = Boolean(this.staticIp || process.env.ANGEL_ONE_STATIC_IP);
    const liveReady = staticOk && process.env.LIVE_TRADING_ENABLED === 'true';
    return {
      ok: true,
      status: liveReady ? 'CONNECTED_TRADING' : 'CONNECTED_READ_ONLY',
    };
  }

  disconnect(): void {
    this.accessToken = '';
    if (this.useRuntimeVault) {
      clearVaultedBrokerCredentials('angel_one');
    }
  }

  async getStatus(): Promise<BrokerAccountSummary> {
    const state = getServerState();
    const vaulted = this.useRuntimeVault ? getVaultedBrokerCredentials('angel_one') : null;
    const credsPresent = Boolean(this.apiKey && (this.clientCode || this.accessToken));
    const staticIpConfigured = Boolean(
      this.staticIp || vaulted?.staticIp || process.env.ANGEL_ONE_STATIC_IP,
    );

    let funds = 0;
    let marginUsed = 0;
    let availableMargin = 0;
    let status: BrokerConnectionStatus = 'NOT_CONNECTED';
    let lastError: string | null = null;
    let accountIdentifierMasked =
      vaulted?.accountIdentifierMasked ?? maskAccountId(this.clientCode);
    let sessionExpiryUtc: string | null =
      vaulted?.sessionExpiryUtc ?? extractJwtExpiryUtc(this.accessToken);
    let lastSyncUtc: string | null = null;
    let notes =
      'NOT_CONNECTED — requires SmartAPI API Key, Client Code, PIN & 2FA TOTP, plus registered Static IP for live orders.';

    if (!credsPresent) {
      status = 'CONFIGURATION_REQUIRED';
    } else if (!this.accessToken && !(this.mpin && this.totpSecret)) {
      status = 'AUTHENTICATION_REQUIRED';
      notes =
        'SmartAPI key & client ID configured; authenticate with daily 6-digit TOTP or session token.';
    } else {
      const sessionCheck = await this.validateSession();
      if (!sessionCheck.valid) {
        status = sessionCheck.status ?? 'SESSION_EXPIRED';
        lastError = sessionCheck.reason ?? 'Angel One SmartAPI session expired or unreachable.';
        notes = lastError;
      } else {
        try {
          const f = await this.getFunds();
          funds = f.availableFundsInr;
          marginUsed = f.marginUsedInr;
          availableMargin = f.availableMarginInr ?? f.availableFundsInr;
          const profile = await this.getAccountProfile();
          if (profile.clientId) {
            accountIdentifierMasked = maskAccountId(profile.clientId);
          }
          sessionExpiryUtc =
            sessionCheck.expiresAtUtc ??
            extractJwtExpiryUtc(this.accessToken) ??
            computeNextIstResetUtc(5, 30);
          lastSyncUtc = new Date().toISOString();
          const liveEnabled = staticIpConfigured && process.env.LIVE_TRADING_ENABLED === 'true';
          status = liveEnabled ? 'CONNECTED_TRADING' : 'CONNECTED_READ_ONLY';
          notes = liveEnabled
            ? 'CONNECTED_TRADING — Connected via Angel One SmartAPI with registered static IP.'
            : !staticIpConfigured
              ? 'CONNECTED_READ_ONLY — Connected via Angel One SmartAPI; mandatory static IP not configured for live order placement.'
              : 'CONNECTED_READ_ONLY — Connected via Angel One SmartAPI (LIVE_TRADING_ENABLED=false kill switch active).';
        } catch (err) {
          status = 'CONNECTION_FAILED';
          lastError = err instanceof Error ? err.message : 'SmartAPI getRMS failed.';
          notes = lastError;
        }
      }
    }

    const connected = isBrokerStatusConnected(status);
    return {
      brokerId: 'angel_one',
      displayName: 'Angel One SmartAPI',
      status,
      apiAccessStatus: connected
        ? 'SmartAPI Verified'
        : credsPresent
          ? 'SmartAPI Credentials Present — Session Verification Required'
          : 'SmartAPI Credentials & Static IP Required',
      accountIdentifierMasked,
      marketDataPermission: connected,
      executionPermission: status === 'CONNECTED_TRADING',
      availableFundsInr: funds,
      availableMarginInr: availableMargin,
      marginUsedInr: marginUsed,
      sessionExpiryUtc,
      lastSyncUtc,
      isActiveExecutionBroker: state.activeExecutionBroker === 'angel_one',
      isActiveDataProvider: state.activeMarketDataProvider === 'angel_one',
      isSimulated: false,
      staticIpRequired: true,
      staticIpConfigured,
      lastError,
      notes,
    };
  }

  async validateSession(): Promise<{
    valid: boolean;
    expiresAtUtc: string | null;
    status?: BrokerConnectionStatus;
    reason?: string;
  }> {
    if (!this.accessToken && this.apiKey && this.clientCode && this.mpin && this.totpSecret) {
      await this.authenticateSession();
    }
    if (!this.accessToken) {
      return {
        valid: false,
        expiresAtUtc: null,
        status: this.apiKey ? 'AUTHENTICATION_REQUIRED' : 'CONFIGURATION_REQUIRED',
        reason: 'Angel One SmartAPI session token missing.',
      };
    }
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/user/v1/getRMS`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (res.status === 429) {
        return {
          valid: false,
          expiresAtUtc: null,
          status: 'RATE_LIMITED',
          reason: 'SmartAPI rate limit (429) exceeded; retry shortly.',
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          valid: false,
          expiresAtUtc: null,
          status: 'SESSION_EXPIRED',
          reason: `SmartAPI session expired or unauthorized (HTTP ${res.status}).`,
        };
      }
      if (!res.ok) {
        return {
          valid: false,
          expiresAtUtc: null,
          status: 'CONNECTION_FAILED',
          reason: `SmartAPI getRMS HTTP ${res.status}`,
        };
      }
      const json = (await res.json().catch(() => ({}))) as {
        status?: boolean;
        message?: string;
        errorcode?: string;
      };
      if (json.status === false) {
        const expired = json.errorcode === 'AG8001' || json.errorcode === 'AG8002';
        return {
          valid: false,
          expiresAtUtc: null,
          status: expired ? 'SESSION_EXPIRED' : 'CONNECTION_FAILED',
          reason: json.message ?? `SmartAPI getRMS rejected (${json.errorcode ?? 'unknown'})`,
        };
      }
      return {
        valid: true,
        expiresAtUtc: extractJwtExpiryUtc(this.accessToken) ?? computeNextIstResetUtc(5, 30),
        status: 'CONNECTED_READ_ONLY',
      };
    } catch (err) {
      return {
        valid: false,
        expiresAtUtc: null,
        status: 'CONNECTION_FAILED',
        reason: err instanceof Error ? err.message : 'Network error checking SmartAPI session.',
      };
    }
  }

  async getFunds() {
    if (!this.accessToken) {
      return { availableFundsInr: 0, availableMarginInr: 0, marginUsedInr: 0, isSimulated: false };
    }
    const res = await this.fetchFn(
      `${ANGEL_ONE_BASE}/rest/secure/angelbroking/user/v1/getRMS`,
      {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) throw new Error(`SmartAPI getRMS HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: { availablecash?: string; net?: string; utiliseddebits?: string };
    };
    const cash = Number(json.data?.availablecash ?? 0);
    const net = Number(json.data?.net ?? cash);
    return {
      availableFundsInr: cash,
      availableMarginInr: Number.isFinite(net) ? net : cash,
      marginUsedInr: Number(json.data?.utiliseddebits ?? 0),
      isSimulated: false,
    };
  }

  async getInstruments(index: IndexSymbol): Promise<InstrumentMetadata[]> {
    try {
      const res = await this.fetchFn(ANGEL_ONE_SCRIP_MASTER_URL, {
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return [];
      const records = (await res.json()) as AngelScripRecord[];
      return parseAngelOneDerivativeMaster(records, index).slice(0, 200);
    } catch {
      return [];
    }
  }

  async getQuote(index: IndexSymbol): Promise<MarketQuote | null> {
    if (!this.accessToken) return null;
    const exchange = index === 'SENSEX' ? 'BSE' : 'NSE';
    const symbolToken = index === 'SENSEX' ? '99919000' : '99926000';
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/market/v1/quote`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            mode: 'FULL',
            exchangeTokens: { [exchange]: [symbolToken] },
          }),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        data?: {
          fetched?: Array<{
            ltp?: number;
            open?: number;
            high?: number;
            low?: number;
            close?: number;
            netChange?: number;
            percentChange?: number;
            tradeVolume?: number;
          }>;
        };
      };
      const item = json.data?.fetched?.[0];
      if (!item || typeof item.ltp !== 'number') return null;
      return {
        symbol: index,
        exchange,
        ltp: item.ltp,
        open: item.open ?? item.ltp,
        high: item.high ?? item.ltp,
        low: item.low ?? item.ltp,
        close: item.close ?? item.ltp,
        prevClose: item.close ?? item.ltp,
        change: item.netChange ?? 0,
        changePct: item.percentChange ?? 0,
        volume: item.tradeVolume ?? null,
        timestampUtc: new Date().toISOString(),
        sourceLabel: 'Angel One SmartAPI',
        freshness: 'LIVE',
        isSimulated: false,
      };
    } catch {
      return null;
    }
  }

  async getCandles(index: IndexSymbol, timeframe: Timeframe, count = 140): Promise<Candle[]> {
    if (!this.accessToken) return [];
    const intervalMap: Record<Timeframe, string | null> = {
      '1m': 'ONE_MINUTE',
      '3m': 'THREE_MINUTE',
      '5m': 'FIVE_MINUTE',
      '15m': 'FIFTEEN_MINUTE',
      '30m': 'THIRTY_MINUTE',
      '1h': 'ONE_HOUR',
      '2h': null,
      '4h': null,
      '1d': 'ONE_DAY',
      '1w': null,
      '1M': null,
    };
    const angelInterval = intervalMap[timeframe] ?? 'FIVE_MINUTE';
    const exchange = index === 'SENSEX' ? 'BSE' : 'NSE';
    const symboltoken = index === 'SENSEX' ? '99919000' : '99926000';
    const now = new Date();
    const lookbackDays = timeframe === '1d' ? Math.max(count, 180) : 7;
    const from = new Date(now.getTime() - lookbackDays * 86_400_000);
    const fmt = (d: Date) => {
      const ist = new Date(d.getTime() + 5.5 * 3600_000);
      return `${ist.toISOString().slice(0, 10)} ${ist.toISOString().slice(11, 16)}`;
    };

    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/historical/v1/getCandleData`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            exchange,
            symboltoken,
            interval: angelInterval,
            fromdate: fmt(from),
            todate: fmt(now),
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!res.ok) return [];
      const json = (await res.json()) as {
        status?: boolean;
        data?: Array<[string, number, number, number, number, number]>;
      };
      if (!json.status || !Array.isArray(json.data)) return [];
      return json.data.slice(-count).map(([ts, o, h, l, c, v]) => ({
        time: Math.floor(new Date(ts).getTime() / 1000),
        open: Number(o),
        high: Number(h),
        low: Number(l),
        close: Number(c),
        volume: Number(v ?? 0),
        isClosed: true,
      }));
    } catch {
      return [];
    }
  }

  async getOptionChain(index: IndexSymbol): Promise<OptionChainSnapshot | null> {
    if (!this.accessToken) return null;
    try {
      const [quote, instruments] = await Promise.all([
        this.getQuote(index),
        this.getInstruments(index),
      ]);
      if (!quote || instruments.length === 0) return null;

      const sortedExpiries = Array.from(
        new Set(instruments.map((i) => i.expiry).filter((e): e is string => Boolean(e))),
      ).sort();
      const nearestExpiry = sortedExpiries[0];
      if (!nearestExpiry) return null;

      const expiryInstruments = instruments.filter((i) => i.expiry === nearestExpiry);
      const step = index === 'SENSEX' ? 100 : 50;
      const atmStrike = Math.round(quote.ltp / step) * step;
      const nearby = expiryInstruments.filter(
        (i): i is InstrumentMetadata & { strike: number } =>
          i.strike !== null &&
          (i.optionType === 'CE' || i.optionType === 'PE') &&
          Math.abs(i.strike - atmStrike) <= step * 5,
      );
      if (nearby.length === 0) return null;

      const exchSeg = index === 'SENSEX' ? 'BFO' : 'NFO';
      const tokens = nearby.map((i) => i.instrumentToken).slice(0, 40);

      const quoteRes = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/market/v1/quote`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            mode: 'FULL',
            exchangeTokens: { [exchSeg]: tokens },
          }),
          signal: AbortSignal.timeout(7000),
        },
      );
      if (!quoteRes.ok) return null;
      const quoteJson = (await quoteRes.json()) as {
        data?: {
          fetched?: Array<{
            symbolToken?: string;
            ltp?: number;
            tradeVolume?: number;
            opnInterest?: number;
            depth?: {
              buy?: Array<{ price?: number }>;
              sell?: Array<{ price?: number }>;
            };
          }>;
        };
      };
      const byToken = new Map(
        (quoteJson.data?.fetched ?? [])
          .filter((q) => q.symbolToken)
          .map((q) => [q.symbolToken!, q]),
      );

      const rowsByStrike = new Map<
        number,
        {
          strike: number;
          expiry: string;
          callMoneyness: 'ITM' | 'ATM' | 'OTM';
          putMoneyness: 'ITM' | 'ATM' | 'OTM';
          ce: OptionChainSnapshot['rows'][number]['ce'];
          pe: OptionChainSnapshot['rows'][number]['pe'];
        }
      >();

      for (const inst of nearby) {
        if (inst.optionType !== 'CE' && inst.optionType !== 'PE') continue;
        const q = byToken.get(inst.instrumentToken);
        const ltp = Number(q?.ltp ?? 0);
        const bid = Number(q?.depth?.buy?.[0]?.price ?? ltp);
        const ask = Number(q?.depth?.sell?.[0]?.price ?? ltp);
        const spread = Number(Math.max(0, ask - bid).toFixed(2));
        const oi = Number(q?.opnInterest ?? 0);
        const volume = Number(q?.tradeVolume ?? 0);
        const liqScore = oi > 50_000 && volume > 10_000 ? 90 : oi > 10_000 ? 60 : 30;

        const entry = {
          tradingSymbol: inst.tradingSymbol,
          instrumentToken: inst.instrumentToken,
          exchange: inst.exchange,
          optionType: inst.optionType,
          strike: inst.strike,
          expiry: nearestExpiry,
          lotSize: inst.lotSize,
          ltp,
          bid,
          ask,
          spread,
          volume,
          oi,
          oiChange: 0,
          iv: 0,
          greeks: { delta: 0, gamma: 0, theta: 0, vega: 0 },
          liquidityScore: liqScore,
          verified: inst.verified,
          isSimulated: false,
        };

        const row = rowsByStrike.get(inst.strike) ?? {
          strike: inst.strike,
          expiry: nearestExpiry,
          callMoneyness:
            inst.strike === atmStrike ? 'ATM' : inst.strike < atmStrike ? 'ITM' : 'OTM',
          putMoneyness:
            inst.strike === atmStrike ? 'ATM' : inst.strike > atmStrike ? 'ITM' : 'OTM',
          ce: null,
          pe: null,
        };
        if (inst.optionType === 'CE') row.ce = entry;
        else row.pe = entry;
        rowsByStrike.set(inst.strike, row);
      }

      const rows = Array.from(rowsByStrike.values()).sort((a, b) => a.strike - b.strike);
      const totalCeOi = rows.reduce((s, r) => s + (r.ce?.oi ?? 0), 0);
      const totalPeOi = rows.reduce((s, r) => s + (r.pe?.oi ?? 0), 0);
      const totalCeVol = rows.reduce((s, r) => s + (r.ce?.volume ?? 0), 0);
      const totalPeVol = rows.reduce((s, r) => s + (r.pe?.volume ?? 0), 0);

      return {
        index,
        spotPrice: quote.ltp,
        atmStrike,
        expiry: nearestExpiry,
        availableExpiries: sortedExpiries,
        pcrOi: totalCeOi > 0 ? Number((totalPeOi / totalCeOi).toFixed(2)) : null,
        pcrVolume: totalCeVol > 0 ? Number((totalPeVol / totalCeVol).toFixed(2)) : null,
        maxPainStrike: atmStrike,
        timestampUtc: new Date().toISOString(),
        sourceLabel: 'Angel One SmartAPI ScripMaster + FULL Quote',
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
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/getPosition`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return [];
      const json = (await res.json()) as {
        data?: Array<{
          tradingsymbol?: string;
          symboltoken?: string;
          exchange?: string;
          netqty?: string;
          buyavgprice?: string;
          ltp?: string;
          pnl?: string;
          realised?: string;
          unrealised?: string;
          strikeprice?: string;
          expirydate?: string;
          optiontype?: string;
          lotsize?: string;
        }>;
      };
      const rows = json.data ?? [];
      return rows
        .filter((r) => r.tradingsymbol && Number(r.netqty ?? 0) !== 0)
        .map((r) => {
          const sym = r.tradingsymbol!;
          const qty = Math.abs(Number(r.netqty ?? 0));
          const avg = Number(r.buyavgprice ?? 0);
          const ltp = Number(r.ltp ?? avg);
          return {
            positionId: `angel-${r.symboltoken ?? sym}`,
            brokerId: 'angel_one' as const,
            executionMode: 'CONFIRMED_LIVE' as const,
            strategySource: 'technical_combined' as const,
            index: sym.includes('SENSEX') ? ('SENSEX' as const) : ('NIFTY 50' as const),
            exchange: r.exchange === 'BFO' ? ('BFO' as const) : ('NFO' as const),
            tradingSymbol: sym,
            instrumentToken: r.symboltoken ?? sym,
            strike: Number(r.strikeprice ?? 0),
            expiry: r.expirydate ?? '',
            optionType: r.optiontype === 'PE' || sym.endsWith('PE') ? ('PE' as const) : ('CE' as const),
            lotSize: Math.max(1, Number(r.lotsize ?? 1)),
            filledQuantity: qty,
            remainingQuantity: qty,
            averageEntryPrice: avg,
            currentMarketPrice: ltp,
            unrealizedPnlInr: Number(r.unrealised ?? (ltp - avg) * qty),
            realizedPnlInr: Number(r.realised ?? 0),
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
      return getServerState().livePositions.filter((p) => p.brokerId === 'angel_one');
    }
  }

  async getOrders(): Promise<OrderTicket[]> {
    const localOrders = getServerState().liveOrders.filter((o) => o.brokerId === 'angel_one');
    if (!this.accessToken) return localOrders;
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/getOrderBook`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return localOrders;
      const json = (await res.json()) as {
        data?: Array<{
          orderid?: string;
          uniqueorderid?: string;
          tradingsymbol?: string;
          symboltoken?: string;
          exchange?: string;
          transactiontype?: string;
          ordertype?: string;
          quantity?: string;
          price?: string;
          triggerprice?: string;
          filledshares?: string;
          averageprice?: string;
          orderstatus?: string;
          strikeprice?: string;
          expirydate?: string;
          optiontype?: string;
          updatetime?: string;
        }>;
      };
      const items = json.data ?? [];
      if (items.length === 0) return localOrders;
      return items.map((row) => {
        const rawStatus = (row.orderstatus ?? 'open').toLowerCase();
        const mappedStatus: OrderTicket['status'] =
          rawStatus === 'complete'
            ? 'FILLED'
            : rawStatus === 'cancelled'
              ? 'CANCELLED'
              : rawStatus === 'rejected'
                ? 'REJECTED'
                : 'OPEN';
        const sym = row.tradingsymbol ?? 'NIFTY';
        return {
          orderId: row.uniqueorderid ?? row.orderid ?? sym,
          brokerOrderId: row.orderid ?? null,
          idempotencyKey: row.uniqueorderid ?? row.orderid ?? sym,
          approvalHash: '',
          brokerId: 'angel_one',
          executionMode: 'CONFIRMED_LIVE',
          strategySource: 'technical_combined',
          index: sym.includes('SENSEX') ? 'SENSEX' : 'NIFTY 50',
          exchange: row.exchange === 'BFO' ? 'BFO' : 'NFO',
          tradingSymbol: sym,
          instrumentToken: row.symboltoken ?? sym,
          strike: Number(row.strikeprice ?? 0),
          expiry: row.expirydate ?? '',
          optionType: row.optiontype === 'PE' || sym.endsWith('PE') ? 'PE' : 'CE',
          lots: 1,
          lotSize: 1,
          quantity: Math.max(1, Number(row.quantity ?? 1)),
          filledQuantity: Number(row.filledshares ?? 0),
          averageFillPrice: Number(row.averageprice ?? 0) || null,
          side: row.transactiontype === 'SELL' ? 'SELL' : 'BUY',
          orderType: (row.ordertype === 'LIMIT' || row.ordertype === 'SL' || row.ordertype === 'SL-M'
            ? row.ordertype
            : 'MARKET') as OrderTicket['orderType'],
          limitPrice: Number(row.price ?? 0) || null,
          triggerPrice: Number(row.triggerprice ?? 0) || null,
          stopLoss: null,
          target1: null,
          target2: null,
          status: mappedStatus,
          confirmationExpiresAtUtc: new Date().toISOString(),
          createdAtUtc: new Date().toISOString(),
          updatedAtUtc: new Date().toISOString(),
          estimatedChargesInr: 0,
          rejectionReason: mappedStatus === 'REJECTED' ? `Angel One order ${rawStatus}` : null,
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
    if (!this.accessToken) {
      return orders.filter((o) => o.status === 'FILLED');
    }
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/getTradeBook`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return orders.filter((o) => o.status === 'FILLED');
      const json = (await res.json()) as {
        data?: Array<{
          orderid?: string;
          tradingsymbol?: string;
          symboltoken?: string;
          exchange?: string;
          transactiontype?: string;
          fillsize?: string;
          fillprice?: string;
        }>;
      };
      const rows = json.data ?? [];
      if (rows.length === 0) return orders.filter((o) => o.status === 'FILLED');
      return rows.map((row) => {
        const sym = row.tradingsymbol ?? 'NIFTY';
        return {
          orderId: row.orderid ?? sym,
          brokerOrderId: row.orderid ?? null,
          idempotencyKey: row.orderid ?? sym,
          approvalHash: '',
          brokerId: 'angel_one',
          executionMode: 'CONFIRMED_LIVE',
          strategySource: 'technical_combined',
          index: sym.includes('SENSEX') ? 'SENSEX' : 'NIFTY 50',
          exchange: row.exchange === 'BFO' ? 'BFO' : 'NFO',
          tradingSymbol: sym,
          instrumentToken: row.symboltoken ?? sym,
          strike: 0,
          expiry: '',
          optionType: sym.endsWith('PE') ? 'PE' : 'CE',
          lots: 1,
          lotSize: 1,
          quantity: Math.max(1, Number(row.fillsize ?? 1)),
          filledQuantity: Number(row.fillsize ?? 0),
          averageFillPrice: Number(row.fillprice ?? 0) || null,
          side: row.transactiontype === 'SELL' ? 'SELL' : 'BUY',
          orderType: 'MARKET',
          limitPrice: Number(row.fillprice ?? 0) || null,
          triggerPrice: null,
          stopLoss: null,
          target1: null,
          target2: null,
          status: 'FILLED',
          confirmationExpiresAtUtc: new Date().toISOString(),
          createdAtUtc: new Date().toISOString(),
          updatedAtUtc: new Date().toISOString(),
          estimatedChargesInr: 0,
          rejectionReason: null,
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
      return orders.filter((o) => o.status === 'FILLED');
    }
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
        message: 'LIVE_TRADING_ENABLED is false; real Angel One order blocked.',
      };
    }
    if (!this.staticIp) {
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: null,
        status: 'REJECTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'ANGEL_ONE_STATIC_IP missing; SEBI static IP requirement not satisfied.',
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
        message: 'Angel One SmartAPI access token missing.',
      };
    }

    const angelProduct = ticket.productType === 'MIS' || ticket.productType === 'INTRADAY' ? 'INTRADAY' : 'CARRYFORWARD';
    const orderType = ticket.orderType;
    const priceStr =
      orderType === 'MARKET' || orderType === 'SL-M' ? '0' : String(ticket.limitPrice ?? 0);
    const triggerStr =
      orderType === 'SL' || orderType === 'SL-M'
        ? String(ticket.triggerPrice ?? ticket.stopLoss ?? 0)
        : '0';

    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/placeOrder`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            variety: orderType === 'SL' || orderType === 'SL-M' ? 'STOPLOSS' : 'NORMAL',
            tradingsymbol: ticket.tradingSymbol,
            symboltoken: ticket.instrumentToken,
            transactiontype: ticket.side,
            exchange: ticket.exchange,
            ordertype: orderType,
            producttype: angelProduct,
            duration: ticket.validity ?? 'DAY',
            price: priceStr,
            triggerprice: triggerStr,
            squareoff: '0',
            stoploss: '0',
            quantity: String(ticket.quantity),
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      const json = (await res.json()) as {
        status?: boolean;
        message?: string;
        data?: { orderid?: string; uniqueorderid?: string };
      };
      if (!res.ok || !json.status) {
        return {
          success: false,
          brokerOrderId: null,
          uniqueOrderId: null,
          status: 'REJECTED',
          filledQuantity: 0,
          averageFillPrice: null,
          message: json.message ?? `SmartAPI placeOrder HTTP ${res.status}`,
        };
      }
      return {
        success: true,
        brokerOrderId: json.data?.orderid ?? null,
        uniqueOrderId: json.data?.uniqueorderid ?? null,
        status: 'SUBMITTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'Order submitted to Angel One SmartAPI; reconcile via individualOrderDetails.',
      };
    } catch (err) {
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: ticket.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: 0,
        averageFillPrice: null,
        uncertainTimeout: true,
        message:
          err instanceof Error
            ? `SmartAPI timeout (${err.message}). Reconcile getOrderBook before retrying.`
            : 'Uncertain SmartAPI failure; reconcile before retrying.',
      };
    }
  }

  async modifyOrder(
    orderId: string,
    patch: { limitPrice?: number; stopLoss?: number },
  ): Promise<BrokerOrderResult> {
    if (!this.accessToken || process.env.LIVE_TRADING_ENABLED !== 'true') {
      return {
        success: false,
        brokerOrderId: orderId,
        uniqueOrderId: null,
        status: 'REJECTED',
        filledQuantity: 0,
        averageFillPrice: null,
        message: 'Angel One order modification blocked while live trading is disabled or token missing.',
      };
    }
    const res = await this.fetchFn(
      `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/modifyOrder`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          variety: 'NORMAL',
          orderid: orderId,
          price: String(patch.limitPrice ?? 0),
          triggerprice: String(patch.stopLoss ?? 0),
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    return {
      success: res.ok,
      brokerOrderId: orderId,
      uniqueOrderId: null,
      status: res.ok ? 'OPEN' : 'REJECTED',
      filledQuantity: 0,
      averageFillPrice: null,
      message: res.ok ? 'Angel One order modified.' : `SmartAPI modify HTTP ${res.status}`,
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
        message: 'Angel One cancel blocked while live trading is disabled or token missing.',
      };
    }
    const res = await this.fetchFn(
      `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/cancelOrder`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ variety: 'NORMAL', orderid: orderId }),
        signal: AbortSignal.timeout(6000),
      },
    );
    return {
      success: res.ok,
      brokerOrderId: orderId,
      uniqueOrderId: null,
      status: res.ok ? 'CANCELLED' : 'REJECTED',
      filledQuantity: 0,
      averageFillPrice: null,
      message: res.ok ? 'Angel One order cancelled.' : `SmartAPI cancel HTTP ${res.status}`,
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
        message: 'Cannot reconcile without SmartAPI token.',
      };
    }

    if (!order.brokerOrderId) {
      const book = await this.getOrders().catch(() => []);
      const found = book.find(
        (item) =>
          item.idempotencyKey === order.idempotencyKey || item.orderId === order.orderId,
      );
      if (found) {
        return {
          success: true,
          brokerOrderId: found.brokerOrderId,
          uniqueOrderId: order.idempotencyKey,
          status: found.status,
          filledQuantity: found.filledQuantity,
          averageFillPrice: found.averageFillPrice,
          message: `Recovered SmartAPI order via getOrderBook: ${found.status}`,
        };
      }
      return {
        success: false,
        brokerOrderId: null,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: 'Order not found in SmartAPI order book; verify in Angel One before retrying.',
      };
    }
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/details/${encodeURIComponent(order.brokerOrderId)}`,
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
          message: `SmartAPI reconciliation HTTP ${res.status}`,
        };
      }
      const json = (await res.json()) as {
        data?: { orderstatus?: string; filledshares?: string; averageprice?: string };
      };
      const rawStatus = (json.data?.orderstatus ?? 'open').toLowerCase();
      const mapped: OrderTicket['status'] =
        rawStatus === 'complete'
          ? 'FILLED'
          : rawStatus === 'cancelled'
            ? 'CANCELLED'
            : rawStatus === 'rejected'
              ? 'REJECTED'
              : 'OPEN';
      return {
        success: true,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: mapped,
        filledQuantity: Number(json.data?.filledshares ?? order.filledQuantity),
        averageFillPrice: Number(json.data?.averageprice ?? order.averageFillPrice ?? 0) || null,
        message: `Reconciled SmartAPI order ${order.brokerOrderId}: ${mapped}`,
      };
    } catch (err) {
      return {
        success: false,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: err instanceof Error ? err.message : 'SmartAPI reconciliation failed.',
      };
    }
  }
}
