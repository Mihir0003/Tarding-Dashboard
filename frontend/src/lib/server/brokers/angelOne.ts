import crypto from 'node:crypto';
import {
  BrokerAccountSummary,
  Candle,
  IndexSymbol,
  InstrumentMetadata,
  MarketQuote,
  OptionChainSnapshot,
  OrderTicket,
  PositionRecord,
} from '@liquidity-intelligence/shared-types';
import { getServerState } from '../store';
import { BrokerOrderResult, IBrokerAdapter } from './types';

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
  private readonly apiKey: string;
  private readonly clientCode: string;
  private readonly mpin: string;
  private readonly totpSecret: string;
  private readonly staticIp: string;
  private accessToken: string;
  private readonly fetchFn: typeof fetch;

  constructor(cfg: AngelOneConfig = {}) {
    this.apiKey = cfg.apiKey ?? process.env.ANGEL_ONE_API_KEY ?? '';
    this.clientCode = cfg.clientCode ?? process.env.ANGEL_ONE_CLIENT_CODE ?? '';
    this.mpin = cfg.mpin ?? process.env.ANGEL_ONE_MPIN ?? '';
    this.totpSecret = cfg.totpSecret ?? process.env.ANGEL_ONE_TOTP_SECRET ?? '';
    this.staticIp = cfg.staticIp ?? process.env.ANGEL_ONE_STATIC_IP ?? '';
    this.accessToken = cfg.accessToken ?? process.env.ANGEL_ONE_ACCESS_TOKEN ?? '';
    this.fetchFn = cfg.fetchImpl ?? fetch;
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

  async authenticateSession(): Promise<boolean> {
    if (!this.apiKey || !this.clientCode || !this.mpin || !this.totpSecret) {
      return false;
    }
    try {
      const totp = generateTotpCode(this.totpSecret);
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
      if (!res.ok) return false;
      const json = (await res.json()) as {
        status?: boolean;
        data?: { jwtToken?: string };
      };
      if (json.status && json.data?.jwtToken) {
        this.accessToken = json.data.jwtToken;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async getStatus(): Promise<BrokerAccountSummary> {
    const state = getServerState();
    const credsPresent = Boolean(this.apiKey && this.clientCode);
    const staticIpConfigured = Boolean(this.staticIp);
    let funds = 0;
    let marginUsed = 0;
    let status: BrokerAccountSummary['status'] = credsPresent ? 'CONNECTED' : 'REQUIRES_AUTH';
    let notes =
      'Requires SmartAPI Key, Client Code, MPIN, TOTP, and whitelisted static IP per SEBI/exchange rules.';

    if (credsPresent && this.accessToken) {
      const f = await this.getFunds().catch(() => null);
      if (f) {
        funds = f.availableFundsInr;
        marginUsed = f.marginUsedInr;
        notes = staticIpConfigured
          ? 'Connected via Angel One SmartAPI with static IP configured.'
          : 'Connected for read-only inspection; static IP missing for live order placement.';
      } else {
        status = 'EXPIRED';
        notes = 'Angel One SmartAPI session expired or unreachable.';
      }
    } else if (credsPresent && !this.accessToken) {
      status = 'REQUIRES_AUTH';
      notes = 'SmartAPI credentials configured; awaiting daily TOTP session login.';
    }

    return {
      brokerId: 'angel_one',
      displayName: 'Angel One SmartAPI',
      status,
      apiAccessStatus: credsPresent
        ? 'SmartAPI Credentials Configured'
        : 'SmartAPI Credentials & Static IP Required',
      marketDataPermission: status === 'CONNECTED',
      executionPermission:
        status === 'CONNECTED' &&
        staticIpConfigured &&
        process.env.LIVE_TRADING_ENABLED === 'true',
      availableFundsInr: funds,
      marginUsedInr: marginUsed,
      sessionExpiryUtc: null,
      lastSyncUtc: status === 'CONNECTED' ? new Date().toISOString() : null,
      isActiveExecutionBroker: state.activeExecutionBroker === 'angel_one',
      isActiveDataProvider: state.activeMarketDataProvider === 'angel_one',
      isSimulated: false,
      staticIpRequired: true,
      staticIpConfigured,
      notes,
    };
  }

  async validateSession() {
    if (!this.accessToken && this.apiKey && this.clientCode && this.mpin && this.totpSecret) {
      await this.authenticateSession();
    }
    if (!this.accessToken) {
      return { valid: false, expiresAtUtc: null, reason: 'Angel One SmartAPI session token missing.' };
    }
    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/user/v1/getRMS`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(5000),
        },
      );
      return {
        valid: res.ok,
        expiresAtUtc: null,
        reason: res.ok ? undefined : `SmartAPI getRMS HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        valid: false,
        expiresAtUtc: null,
        reason: err instanceof Error ? err.message : 'Network error checking SmartAPI session.',
      };
    }
  }

  async getFunds() {
    if (!this.accessToken) {
      return { availableFundsInr: 0, marginUsedInr: 0, isSimulated: false };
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
      data?: { availablecash?: string; utiliseddebits?: string };
    };
    return {
      availableFundsInr: Number(json.data?.availablecash ?? 0),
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

  async getCandles(): Promise<Candle[]> {
    return [];
  }

  async getOptionChain(): Promise<OptionChainSnapshot | null> {
    return null;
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
    return getServerState().liveOrders.filter((o) => o.brokerId === 'angel_one');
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

    try {
      const res = await this.fetchFn(
        `${ANGEL_ONE_BASE}/rest/secure/angelbroking/order/v1/placeOrder`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            variety: ticket.orderType === 'SL' || ticket.orderType === 'SL-M' ? 'STOPLOSS' : 'NORMAL',
            tradingsymbol: ticket.tradingSymbol,
            symboltoken: ticket.instrumentToken,
            transactiontype: ticket.side,
            exchange: ticket.exchange,
            ordertype: ticket.orderType,
            producttype: 'CARRYFORWARD',
            duration: 'DAY',
            price: String(ticket.limitPrice ?? 0),
            triggerprice: String(ticket.triggerPrice ?? 0),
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
    if (!this.accessToken || !order.brokerOrderId) {
      return {
        success: false,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: 'Cannot reconcile without SmartAPI token and brokerOrderId.',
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
