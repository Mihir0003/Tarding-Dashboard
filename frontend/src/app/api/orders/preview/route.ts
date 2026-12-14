import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  BrokerIdSchema,
  ExecutionModeSchema,
  ExchangeSchema,
  IndexSymbolSchema,
  OptionTypeSchema,
  OrderProductTypeSchema,
  OrderSideSchema,
  OrderTicket,
  OrderTypeSchema,
  StrategyModeSchema,
} from '@liquidity-intelligence/shared-types';
import {
  calculatePositionSizing,
  getDemoOptionChain,
} from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled, isLiveTradingKillSwitchActive } from '@/lib/server/auth';
import { isBrokerStatusConnected } from '@/lib/server/brokers/credentialVault';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getIndianMarketSessionInfo } from '@/lib/server/marketSession';
import { computeOrderApprovalHash } from '@/lib/server/orderHash';
import { withConcurrencyLock } from '@/lib/server/persistence';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const PreviewOrderSchema = z.object({
  idempotencyKey: z.string().min(6).max(80),
  brokerId: BrokerIdSchema.optional(),
  executionMode: ExecutionModeSchema.optional(),
  strategySource: StrategyModeSchema.optional(),
  side: OrderSideSchema,
  index: IndexSymbolSchema,
  exchange: ExchangeSchema,
  tradingSymbol: z.string().min(4),
  instrumentToken: z.string().min(2),
  strike: z.number().positive(),
  expiry: z.string().min(4),
  optionType: OptionTypeSchema,
  lots: z.number().int().positive(),
  orderType: OrderTypeSchema.default('LIMIT'),
  productType: OrderProductTypeSchema.optional(),
  validity: z.enum(['DAY', 'IOC']).optional(),
  limitPrice: z.number().positive().nullable().optional(),
  triggerPrice: z.number().positive().nullable().optional(),
  stopLoss: z.number().nonnegative().nullable().optional(),
  target1: z.number().positive().nullable().optional(),
  target2: z.number().positive().nullable().optional(),
  allocatedCapitalInr: z.number().positive().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-preview');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = PreviewOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  return withConcurrencyLock('order-execution', async () => {
    const state = getServerState();
    const data = parsed.data;
    const brokerId = data.brokerId ?? state.activeExecutionBroker;
    const executionMode = data.executionMode ?? state.executionMode;

    if (executionMode === 'MONITOR_ONLY') {
      return NextResponse.json(
        {
          error:
            'Execution mode is MONITOR_ONLY. Switch to PAPER_TRADING or CONFIRMED_LIVE to preview orders.',
        },
        { status: 400 },
      );
    }

    if (executionMode === 'CONFIRMED_LIVE' && brokerId === 'mock') {
      return NextResponse.json(
        { error: 'CONFIRMED_LIVE cannot execute on MockBroker. Select Groww or Angel One.' },
        { status: 400 },
      );
    }

    // Verify contract against authorized live broker option chain / master (never fall back silently to demo in live mode)
    const provider =
      executionMode === 'CONFIRMED_LIVE'
        ? brokerId
        : state.activeMarketDataProvider;
    const allowDemo =
      isDemoModeEnabled() && provider === 'mock' && executionMode !== 'CONFIRMED_LIVE';

    let chain = allowDemo
      ? getDemoOptionChain(data.index)
      : await getBrokerAdapter(provider)
          .getOptionChain(data.index)
          .catch(() => null);

    // If Groww is the execution broker and doesn't have live option chain, check active real data broker (e.g. Angel One)
    if (!chain && executionMode === 'CONFIRMED_LIVE' && state.activeMarketDataProvider !== 'mock') {
      chain = await getBrokerAdapter(state.activeMarketDataProvider)
        .getOptionChain(data.index)
        .catch(() => null);
    }

    let matchingContract: {
      exchange: typeof data.exchange;
      tradingSymbol: string;
      instrumentToken: string;
      strike: number;
      expiry: string;
      optionType: typeof data.optionType;
      lotSize: number;
      ltp: number;
      verified: boolean;
    } | null = null;

    if (chain && chain.freshness !== 'STALE') {
      const found = chain.rows
        .flatMap((r) => [r.ce, r.pe])
        .find(
          (c) =>
            c &&
            c.tradingSymbol === data.tradingSymbol &&
            c.instrumentToken === data.instrumentToken &&
            c.verified,
        );
      if (found) matchingContract = found;
    }

    // Also allow verified broker instrument master match (e.g. Groww CSV or Angel ScripMaster) when explicit limit price supplied
    if (!matchingContract && executionMode === 'CONFIRMED_LIVE') {
      const instruments = await getBrokerAdapter(brokerId)
        .getInstruments(data.index)
        .catch(() => []);
      const inst = instruments.find(
        (i) =>
          i.tradingSymbol === data.tradingSymbol &&
          i.instrumentToken === data.instrumentToken &&
          i.verified,
      );
      if (inst && data.limitPrice) {
        matchingContract = {
          exchange: inst.exchange,
          tradingSymbol: inst.tradingSymbol,
          instrumentToken: inst.instrumentToken,
          strike: inst.strike ?? data.strike,
          expiry: inst.expiry ?? data.expiry,
          optionType: (inst.optionType === 'PE' ? 'PE' : 'CE') as 'CE' | 'PE',
          lotSize: inst.lotSize,
          ltp: data.limitPrice,
          verified: inst.verified,
        };
      }
    }

    if (!matchingContract) {
      return NextResponse.json(
        {
          status: chain ? 'UNVERIFIED_CONTRACT' : 'DATA_UNAVAILABLE',
          error: !chain || chain.freshness === 'STALE'
            ? `Fresh option chain unavailable from provider (${provider}). Order preview disabled.`
            : `Unverified instrument ${data.tradingSymbol}. Contract lookup failed.`,
        },
        { status: !chain || chain.freshness === 'STALE' ? 503 : 400 },
      );
    }

    const adapter = getBrokerAdapter(brokerId);
    const liveBrokerSummary =
      executionMode === 'CONFIRMED_LIVE' ? await adapter.getStatus().catch(() => null) : null;
    const broker =
      liveBrokerSummary ?? state.brokers.find((b) => b.brokerId === brokerId);
    const brokerConnected = Boolean(broker && isBrokerStatusConnected(broker.status));

    const lotSize = matchingContract.lotSize;
    const quantity = data.lots * lotSize;
    const entryPrice = data.limitPrice ?? matchingContract.ltp;
    const stopLoss = data.stopLoss ?? Number((entryPrice * 0.8).toFixed(2));
    const target1 = data.target1 ?? Number((entryPrice * 1.3).toFixed(2));
    const target2 = data.target2 ?? Number((entryPrice * 1.55).toFixed(2));
    const isDuplicate = state.seenIdempotencyKeys.has(data.idempotencyKey);

    // Query authoritative positions for live mode vs paper pool
    const posPool =
      executionMode === 'CONFIRMED_LIVE' && brokerConnected
        ? await adapter.getPositions().catch(() => state.livePositions)
        : executionMode === 'CONFIRMED_LIVE'
          ? state.livePositions
          : state.paperPositions;

    // Prevent unintended short positions on SELL & block duplicate pending SELL exits
    if (data.side === 'SELL') {
      const existing = posPool.find((p) => p.tradingSymbol === data.tradingSymbol);
      const pendingExitOrders = (
        executionMode === 'CONFIRMED_LIVE' ? state.liveOrders : state.paperOrders
      ).filter(
        (o) =>
          o.side === 'SELL' &&
          o.tradingSymbol === data.tradingSymbol &&
          (o.status === 'AWAITING_CONFIRMATION' ||
            o.status === 'SUBMITTED' ||
            o.status === 'ACKNOWLEDGED' ||
            o.status === 'OPEN'),
      );
      const reservedSellQty = pendingExitOrders.reduce(
        (s, o) => s + Math.max(0, o.quantity - o.filledQuantity),
        0,
      );
      const availableToExit = (existing?.remainingQuantity ?? 0) - reservedSellQty;
      if (!existing || availableToExit < quantity) {
        return NextResponse.json(
          {
            error: `Naked option selling is disabled. Available unencumbered long quantity for ${data.tradingSymbol} is ${Math.max(0, availableToExit)} (requested exit ${quantity}).`,
          },
          { status: 400 },
        );
      }
    }

    const todayIst = new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);
    const todaysTrades = state.journal.filter(
      (j) => j.executionMode === executionMode && j.tradeDateIst === todayIst,
    );
    const realizedToday = todaysTrades.reduce((sum, j) => sum + j.realizedPnlInr, 0);
    const currentDailyLossInr = realizedToday < 0 ? Math.abs(realizedToday) : 0;
    const currentIndexExposureInr = posPool
      .filter((p) => p.index === data.index)
      .reduce((sum, p) => sum + p.averageEntryPrice * p.remainingQuantity, 0);

    const sizingSettings = data.allocatedCapitalInr
      ? {
          ...state.riskSettings,
          allocatedTradingCapitalInr: data.allocatedCapitalInr,
        }
      : state.riskSettings;

    const sizing =
      data.side === 'BUY'
        ? calculatePositionSizing({
            index: data.index,
            optionPremiumInr: entryPrice,
            stopLossPremiumInr: stopLoss,
            targetPremiumInr: target1,
            lotSize,
            brokerFundsInr: broker?.availableFundsInr,
            currentDailyLossInr,
            openPositionsCount: posPool.length,
            tradesTodayCount: todaysTrades.length,
            currentIndexExposureInr,
            slippagePct: 0.35,
            settings: sizingSettings,
          })
        : null;

    const riskApproved =
      data.side === 'SELL' ? true : Boolean(sizing && sizing.permissibleLots >= data.lots);

    const liveKillSwitchAllows =
      executionMode !== 'CONFIRMED_LIVE' ||
      (!isLiveTradingKillSwitchActive() && !state.emergencyKillSwitch && brokerId !== 'mock');

    const session = getIndianMarketSessionInfo();
    const quoteFresh = true;
    const dailyLossOk = currentDailyLossInr < state.riskSettings.maxDailyLossInr;

    const checks = {
      userAuthenticated: true,
      brokerConnected,
      quoteFresh,
      instrumentVerified: true,
      riskApproved,
      dailyLossOk,
      duplicateChecked: !isDuplicate,
      explicitApproved: false,
      liveKillSwitchAllows,
    };

    const now = new Date();
    const expires = new Date(now.getTime() + 90 * 1000);
    const approvalHash = computeOrderApprovalHash({
      brokerId,
      executionMode,
      side: data.side,
      tradingSymbol: data.tradingSymbol,
      quantity,
      orderType: data.orderType,
      limitPrice: entryPrice,
      stopLoss,
    });

    const ticket: OrderTicket = {
      orderId: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      brokerOrderId: null,
      idempotencyKey: data.idempotencyKey,
      brokerId,
      executionMode,
      strategySource: data.strategySource ?? state.strategyMode,
      side: data.side,
      index: data.index,
      exchange: matchingContract.exchange,
      tradingSymbol: matchingContract.tradingSymbol,
      instrumentToken: matchingContract.instrumentToken,
      strike: matchingContract.strike,
      expiry: matchingContract.expiry,
      optionType: matchingContract.optionType,
      lots: data.lots,
      lotSize,
      quantity,
      filledQuantity: 0,
      averageFillPrice: null,
      productType: data.productType ?? (brokerId === 'angel_one' ? 'CARRYFORWARD' : 'NRML'),
      validity: data.validity ?? 'DAY',
      orderType: data.orderType,
      limitPrice: data.orderType === 'MARKET' || data.orderType === 'SL-M' ? null : entryPrice,
      triggerPrice: data.triggerPrice ?? (data.orderType === 'SL' || data.orderType === 'SL-M' ? stopLoss : null),
      stopLoss,
      target1,
      target2,
      status: 'AWAITING_CONFIRMATION',
      approvalHash,
      confirmationExpiresAtUtc: expires.toISOString(),
      createdAtUtc: now.toISOString(),
      updatedAtUtc: now.toISOString(),
      checks,
      estimatedChargesInr: sizing
        ? Number((sizing.estimatedBrokerageInr + sizing.estimatedTaxesAndChargesInr).toFixed(2))
        : 55,
      rejectionReason: !riskApproved
        ? sizing?.blockedReason ?? 'Requested lots exceed risk-adjusted ceiling.'
        : isDuplicate
          ? 'Duplicate idempotency key.'
          : executionMode === 'CONFIRMED_LIVE' && !brokerConnected
            ? `Broker ${brokerId} is not connected/verified (${broker?.status ?? 'NOT_CONNECTED'}).`
            : !liveKillSwitchAllows
              ? 'Live trading kill switch is active or real broker is not connected.'
              : null,
      isSimulated: executionMode !== 'CONFIRMED_LIVE' || brokerId === 'mock',
    };

    if (executionMode === 'CONFIRMED_LIVE') {
      state.liveOrders.unshift(ticket);
    } else {
      state.paperOrders.unshift(ticket);
    }

    appendAuditLog(
      'ORDER_PREVIEW',
      `Previewed ${ticket.side} ${ticket.quantity} ${ticket.tradingSymbol} (${ticket.brokerId}/${ticket.executionMode})`,
      auth.user.email,
    );
    persistServerState();

    return NextResponse.json({
      ticket,
      sizing,
      marketSession: session,
      brokerFundsInr: broker?.availableFundsInr ?? null,
    });
  });
}
