import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  BrokerIdSchema,
  ExecutionModeSchema,
  ExchangeSchema,
  IndexSymbolSchema,
  OptionTypeSchema,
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
  limitPrice: z.number().positive().nullable().optional(),
  triggerPrice: z.number().positive().nullable().optional(),
  stopLoss: z.number().nonnegative().nullable().optional(),
  target1: z.number().positive().nullable().optional(),
  target2: z.number().positive().nullable().optional(),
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
        { error: 'Execution mode is MONITOR_ONLY. Switch to PAPER_TRADING or CONFIRMED_LIVE to preview orders.' },
        { status: 400 },
      );
    }

  // Verify contract exists in current authorized option chain (never fall back silently to demo in live mode)
  const provider = state.activeMarketDataProvider;
  const allowDemo = isDemoModeEnabled() && provider === 'mock' && executionMode !== 'CONFIRMED_LIVE';
  const chain = allowDemo
    ? getDemoOptionChain(data.index)
    : await getBrokerAdapter(provider)
        .getOptionChain(data.index)
        .catch(() => null);

  if (!chain || chain.freshness === 'STALE') {
    return NextResponse.json(
      {
        status: 'DATA_UNAVAILABLE',
        error: `Fresh option chain unavailable from provider (${provider}). Order preview disabled.`,
      },
      { status: 503 },
    );
  }
  const matchingContract = chain.rows
    .flatMap((r) => [r.ce, r.pe])
    .find(
      (c) =>
        c &&
        c.tradingSymbol === data.tradingSymbol &&
        c.instrumentToken === data.instrumentToken &&
        c.verified,
    );

  if (!matchingContract) {
    return NextResponse.json(
      { error: `Unverified instrument ${data.tradingSymbol}. Contract lookup failed.` },
      { status: 400 },
    );
  }

  const lotSize = matchingContract.lotSize;
  const quantity = data.lots * lotSize;
  const entryPrice = data.limitPrice ?? matchingContract.ltp;
  const stopLoss = data.stopLoss ?? Number((entryPrice * 0.8).toFixed(2));
  const target1 = data.target1 ?? Number((entryPrice * 1.3).toFixed(2));
  const target2 = data.target2 ?? Number((entryPrice * 1.55).toFixed(2));

  const broker = state.brokers.find((b) => b.brokerId === brokerId);
  const brokerConnected = Boolean(broker && broker.status === 'CONNECTED');
  const isDuplicate = state.seenIdempotencyKeys.has(data.idempotencyKey);

  // Prevent unintended short positions on SELL
  if (data.side === 'SELL') {
    const posPool = executionMode === 'CONFIRMED_LIVE' ? state.livePositions : state.paperPositions;
    const existing = posPool.find(
      (p) => p.tradingSymbol === data.tradingSymbol && p.remainingQuantity >= quantity,
    );
    if (!existing) {
      return NextResponse.json(
        {
          error:
            'Naked option selling is disabled. SELL orders require an existing long position with sufficient remaining quantity.',
        },
        { status: 400 },
      );
    }
  }

  const posPool = executionMode === 'CONFIRMED_LIVE' ? state.livePositions : state.paperPositions;
  const todayIst = new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);
  const todaysTrades = state.journal.filter(
    (j) => j.executionMode === executionMode && j.tradeDateIst === todayIst,
  );
  const realizedToday = todaysTrades.reduce((sum, j) => sum + j.realizedPnlInr, 0);
  const currentDailyLossInr = realizedToday < 0 ? Math.abs(realizedToday) : 0;
  const currentIndexExposureInr = posPool
    .filter((p) => p.index === data.index)
    .reduce((sum, p) => sum + p.averageEntryPrice * p.remainingQuantity, 0);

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
          settings: state.riskSettings,
        })
      : null;

  const riskApproved =
    data.side === 'SELL' ? true : Boolean(sizing && sizing.permissibleLots >= data.lots);

  const liveKillSwitchAllows =
    executionMode !== 'CONFIRMED_LIVE' ||
    (!isLiveTradingKillSwitchActive() && !state.emergencyKillSwitch && brokerId !== 'mock');

  const session = getIndianMarketSessionInfo();
  const quoteFresh = true; // STALE chains are already rejected at line 79 above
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
  const expires = new Date(now.getTime() + 90 * 1000); // 90-second approval validity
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
    orderType: data.orderType,
    limitPrice: entryPrice,
    triggerPrice: data.triggerPrice ?? null,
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
    `Previewed ${ticket.side} ${ticket.quantity} ${ticket.tradingSymbol} (${ticket.executionMode})`,
    auth.user.email,
  );
  await persistServerState();

  return NextResponse.json({
    ticket,
    sizing,
    marketSession: session,
  });
  });
}
