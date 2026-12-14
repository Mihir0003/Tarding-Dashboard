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
import {
  BrokerAccountProfile,
  BrokerCapabilities,
  BrokerOrderResult,
  IBrokerAdapter,
} from './types';

export const GROWW_API_BASE = 'https://api.groww.in';

export interface GrowwConfig {
  apiKey?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Official Groww Trade API v1 adapter.
 * Verified endpoints:
 * - POST https://api.groww.in/v1/token/api/access
 * - GET  https://api.groww.in/v1/margins/detail/user
 * - GET  https://api.groww.in/v1/live-data/quote
 * - GET  https://api.groww.in/v1/portfolio/positions
 * - GET  https://api.groww.in/v1/order/list
 * - GET  https://api.groww.in/v1/order/detail/{groww_order_id}
 * - POST https://api.groww.in/v1/order/create
 * - POST https://api.groww.in/v1/order/modify
 * - POST https://api.groww.in/v1/order/cancel
 */
export class GrowwBrokerAdapter implements IBrokerAdapter {
  readonly brokerId = 'groww' as const;
  private readonly apiKey: string;
  private accessToken: string;
  private readonly fetchFn: typeof fetch;

  constructor(cfg: GrowwConfig = {}) {
    this.apiKey = cfg.apiKey ?? process.env.GROWW_API_KEY ?? '';
    this.accessToken = cfg.accessToken ?? process.env.GROWW_ACCESS_TOKEN ?? '';
    this.fetchFn = cfg.fetchImpl ?? fetch;
  }

  getCapabilities(): BrokerCapabilities {
    return {
      supportsLiveQuotes: true,
      supportsHistoricalCandles: false,
      supportsOptionChain: false,
      supportsNativeStopLoss: true,
      supportsTrailingStop: false,
      supportsOrderModify: true,
      supportsPartialExit: true,
      notes:
        'Groww Trade API v1 supports quotes, funds, positions, orders, SL/SL-M modify, and cancel. Historical F&O candles, option chain Greeks, and broker-native trailing stops require verified data feed or Angel One SmartAPI.',
    };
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

  async exchangeApiKeyForToken(): Promise<boolean> {
    if (!this.apiKey) return false;
    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/token/api/access`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { token?: string; access_token?: string };
      const tok = data.token ?? data.access_token;
      if (tok) {
        this.accessToken = tok;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async getStatus(): Promise<BrokerAccountSummary> {
    const state = getServerState();
    const configured = this.isConfigured();
    let funds = 0;
    let marginUsed = 0;
    let status: BrokerAccountSummary['status'] = configured ? 'CONNECTED' : 'REQUIRES_AUTH';
    let note =
      'Requires official Groww Trading API credentials (and Groww API subscription if applicable). Never collects user password.';

    if (configured && this.accessToken) {
      const fundsRes = await this.getFunds().catch(() => null);
      if (fundsRes) {
        funds = fundsRes.availableFundsInr;
        marginUsed = fundsRes.marginUsedInr;
        note = 'Connected via official Groww Trade API v1 (Bearer token expires ~06:00 IST daily).';
      } else {
        status = 'EXPIRED';
        note = 'Groww token present but validation request failed or token expired.';
      }
    }

    return {
      brokerId: 'groww',
      displayName: 'Groww Trading API',
      status,
      apiAccessStatus: configured
        ? 'Official Groww Trade API v1 Configured'
        : 'Official API Key / Token Not Configured',
      marketDataPermission: status === 'CONNECTED',
      executionPermission: status === 'CONNECTED' && process.env.LIVE_TRADING_ENABLED === 'true',
      availableFundsInr: funds,
      marginUsedInr: marginUsed,
      sessionExpiryUtc: null,
      lastSyncUtc: status === 'CONNECTED' ? new Date().toISOString() : null,
      isActiveExecutionBroker: state.activeExecutionBroker === 'groww',
      isActiveDataProvider: state.activeMarketDataProvider === 'groww',
      isSimulated: false,
      staticIpRequired: true, // SEBI circular Apr 1, 2026 applies to client-hosted API orders
      staticIpConfigured: Boolean(process.env.ANGEL_ONE_STATIC_IP || process.env.GROWW_STATIC_IP),
      notes: note,
    };
  }

  async validateSession() {
    if (!this.accessToken && this.apiKey) {
      await this.exchangeApiKeyForToken();
    }
    if (!this.accessToken) {
      return { valid: false, expiresAtUtc: null, reason: 'GROWW_ACCESS_TOKEN not configured.' };
    }
    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/margins/detail/user`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
      return {
        valid: res.ok,
        expiresAtUtc: null,
        reason: res.ok ? undefined : `Groww session check returned HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        valid: false,
        expiresAtUtc: null,
        reason: err instanceof Error ? err.message : 'Network error validating Groww session.',
      };
    }
  }

  async getFunds() {
    if (!this.accessToken) {
      return { availableFundsInr: 0, marginUsedInr: 0, isSimulated: false };
    }
    const res = await this.fetchFn(`${GROWW_API_BASE}/v1/margins/detail/user`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new Error(`Groww margins error: HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      payload?: { clear_cash?: number; net_margin_used?: number };
      clear_cash?: number;
      net_margin_used?: number;
    };
    const payload = json.payload ?? json;
    return {
      availableFundsInr: Number(payload.clear_cash ?? 0),
      marginUsedInr: Number(payload.net_margin_used ?? 0),
      isSimulated: false,
    };
  }

  async getInstruments(): Promise<InstrumentMetadata[]> {
    // Groww instrument dump requires authenticated session & CSV/API download; return empty until connected
    return [];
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

  async getOptionChain(): Promise<OptionChainSnapshot | null> {
    return null;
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
            realised_pnl?: number;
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
            lotSize: 1,
            filledQuantity: qty,
            remainingQuantity: qty,
            averageEntryPrice: avg,
            currentMarketPrice: avg,
            unrealizedPnlInr: 0,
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
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/order/list?segment=FNO&page=0&page_size=50`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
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
            quantity?: number;
            price?: number;
            trigger_price?: number;
            filled_quantity?: number;
            average_fill_price?: number;
            order_status?: string;
            created_at?: string;
          }>;
        };
      };
      const items = json.payload?.order_list ?? [];
      if (items.length === 0) return localOrders;
      return items.map((row) => {
        const rawStatus = (row.order_status ?? 'OPEN').toUpperCase();
        const mappedStatus: OrderTicket['status'] =
          rawStatus === 'EXECUTED' || rawStatus === 'FILLED'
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
          orderType: (row.order_type === 'LIMIT' || row.order_type === 'SL' || row.order_type === 'SL-M'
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
          rejectionReason: mappedStatus === 'REJECTED' ? `Groww order ${rawStatus}` : null,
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
    try {
      const res = await this.fetchFn(`${GROWW_API_BASE}/v1/order/create`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          trading_symbol: ticket.tradingSymbol,
          quantity: ticket.quantity,
          price: ticket.limitPrice ?? 0,
          trigger_price: ticket.triggerPrice ?? 0,
          validity: 'DAY',
          exchange: ticket.exchange === 'BFO' ? 'BSE' : 'NSE',
          segment: 'FNO',
          product: 'NRML',
          order_type: ticket.orderType,
          transaction_type: ticket.side,
          order_reference_id: orderRefId,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await res.json()) as {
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
      // Never blindly retry after uncertain network timeout; mark UNKNOWN for reconciliation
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
        message: 'Groww order modification blocked while live trading is disabled or token missing.',
      };
    }
    const res = await this.fetchFn(`${GROWW_API_BASE}/v1/order/modify`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        groww_order_id: orderId,
        segment: 'FNO',
        price: patch.limitPrice,
        trigger_price: patch.stopLoss,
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
    if (!this.accessToken || !order.brokerOrderId) {
      return {
        success: false,
        brokerOrderId: order.brokerOrderId,
        uniqueOrderId: order.idempotencyKey,
        status: 'UNKNOWN',
        filledQuantity: order.filledQuantity,
        averageFillPrice: order.averageFillPrice,
        message: 'Cannot reconcile without Groww token and brokerOrderId (check /v1/order/list).',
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
        rawStatus === 'EXECUTED' || rawStatus === 'FILLED'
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
