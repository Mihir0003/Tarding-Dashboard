import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isLiveTradingKillSwitchActive } from '@/lib/server/auth';
import {
  evaluateLiveComplianceChecklist,
  getBrokerAdapter,
} from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { withConcurrencyLock } from '@/lib/server/persistence';
import { appendAuditLog, getServerState, persistServerState, syncMockBrokerFunds } from '@/lib/server/store';
import { computeOrderApprovalHash } from '@/lib/server/orderHash';

const ConfirmOrderSchema = z.object({
  orderId: z.string().min(4),
  approvalHash: z.string().min(8),
  explicitConfirm: z.literal(true),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-confirm');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = ConfirmOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Explicit confirmation and approvalHash are required.' },
      { status: 400 },
    );
  }

  const state = getServerState();
  const { orderId, approvalHash } = parsed.data;

  return withConcurrencyLock('order-execution', async () => {
    const paperMatch = state.paperOrders.find((o) => o.orderId === orderId);
    const liveMatch = state.liveOrders.find((o) => o.orderId === orderId);
    const order = paperMatch ?? liveMatch;

    if (!order) {
      return NextResponse.json({ error: 'Order ticket not found.' }, { status: 404 });
    }

    if (order.status !== 'AWAITING_CONFIRMATION') {
      return NextResponse.json(
        { error: `Order cannot be confirmed from state ${order.status}.` },
        { status: 409 },
      );
    }

  if (Date.now() > Date.parse(order.confirmationExpiresAtUtc)) {
    order.status = 'CANCELLED';
    order.rejectionReason = 'Order approval expired; re-preview required.';
    order.updatedAtUtc = new Date().toISOString();
    return NextResponse.json({ error: order.rejectionReason, order }, { status: 410 });
  }

  const expectedHash = computeOrderApprovalHash({
    brokerId: order.brokerId,
    executionMode: order.executionMode,
    side: order.side,
    tradingSymbol: order.tradingSymbol,
    quantity: order.quantity,
    orderType: order.orderType,
    limitPrice: order.limitPrice,
    stopLoss: order.stopLoss,
  });

  if (approvalHash !== expectedHash) {
    return NextResponse.json(
      { error: 'Material order details changed; approval hash mismatch.' },
      { status: 409 },
    );
  }

  if (state.seenIdempotencyKeys.has(order.idempotencyKey)) {
    order.status = 'REJECTED';
    order.rejectionReason = 'Duplicate order prevented by idempotency key.';
    order.updatedAtUtc = new Date().toISOString();
    return NextResponse.json({ error: order.rejectionReason, order }, { status: 409 });
  }

  if (state.emergencyKillSwitch) {
    return NextResponse.json(
      { error: 'Emergency trading kill switch is active.' },
      { status: 423 },
    );
  }

  if (order.executionMode === 'CONFIRMED_LIVE') {
    const compliance = await evaluateLiveComplianceChecklist({
      brokerId: order.brokerId,
      order: {
        ...order,
        checks: { ...order.checks, explicitApproved: true },
      },
    });
    if (!compliance.allPassed || isLiveTradingKillSwitchActive()) {
      return NextResponse.json(
        {
          error: `Real-money live execution blocked: ${compliance.blockers.join(' ')}`,
          compliance,
        },
        { status: 403 },
      );
    }

    const adapter = getBrokerAdapter(order.brokerId);
    state.seenIdempotencyKeys.add(order.idempotencyKey);
    const liveRes = await adapter.placeOrder(order);
    order.checks.explicitApproved = true;
    order.status = liveRes.status;
    order.brokerOrderId = liveRes.brokerOrderId;
    order.filledQuantity = liveRes.filledQuantity;
    order.averageFillPrice = liveRes.averageFillPrice;
    order.rejectionReason = liveRes.success ? null : liveRes.message;
    order.updatedAtUtc = new Date().toISOString();

    if (liveRes.success && liveRes.brokerOrderId) {
      const recon = await adapter.reconcileOrder(order).catch(() => null);
      if (recon && recon.success) {
        order.status = recon.status;
        order.filledQuantity = recon.filledQuantity;
        order.averageFillPrice = recon.averageFillPrice;
        order.updatedAtUtc = new Date().toISOString();
      }
      const updatedPositions = await adapter.getPositions().catch(() => null);
      if (updatedPositions) {
        state.livePositions = updatedPositions;
      }
    }

    persistServerState();
    appendAuditLog(
      'LIVE_ORDER_SUBMIT',
      `Live order ${order.orderId} (${order.brokerId}) -> ${order.status}: ${liveRes.message}`,
      auth.user.email,
    );
    return NextResponse.json({
      order,
      reconciliationRequired: liveRes.uncertainTimeout ?? order.status === 'SUBMITTED',
      positions: state.livePositions,
    });
  }

  if (!order.checks.riskApproved || !order.checks.quoteFresh || !order.checks.instrumentVerified) {
    order.status = 'REJECTED';
    order.updatedAtUtc = new Date().toISOString();
    return NextResponse.json(
      { error: order.rejectionReason ?? 'Safety validation checks failed.', order },
      { status: 422 },
    );
  }

  // Transition through SUBMITTED -> ACKNOWLEDGED -> FILLED for MockBroker Paper Trading
  state.seenIdempotencyKeys.add(order.idempotencyKey);
  const fillPrice = order.limitPrice ?? 100;
  order.checks.explicitApproved = true;
  order.status = 'FILLED';
  order.brokerOrderId = `MOCK-ORD-${Math.floor(1000 + Math.random() * 9000)}`;
  order.filledQuantity = order.quantity;
  order.averageFillPrice = fillPrice;
  order.updatedAtUtc = new Date().toISOString();

  if (order.side === 'BUY') {
    const existingPos = state.paperPositions.find(
      (p) => p.tradingSymbol === order.tradingSymbol,
    );
    if (existingPos) {
      const totalQty = existingPos.remainingQuantity + order.quantity;
      existingPos.averageEntryPrice = Number(
        (
          (existingPos.averageEntryPrice * existingPos.remainingQuantity +
            fillPrice * order.quantity) /
          totalQty
        ).toFixed(2),
      );
      existingPos.filledQuantity += order.quantity;
      existingPos.remainingQuantity = totalQty;
    } else {
      state.paperPositions.unshift({
        positionId: `pos-${Date.now()}`,
        brokerId: order.brokerId,
        executionMode: order.executionMode,
        strategySource: order.strategySource,
        index: order.index,
        exchange: order.exchange,
        tradingSymbol: order.tradingSymbol,
        instrumentToken: order.instrumentToken,
        strike: order.strike,
        expiry: order.expiry,
        optionType: order.optionType,
        lotSize: order.lotSize,
        filledQuantity: order.quantity,
        remainingQuantity: order.quantity,
        averageEntryPrice: fillPrice,
        currentMarketPrice: fillPrice,
        unrealizedPnlInr: 0,
        realizedPnlInr: 0,
        stopLoss: order.stopLoss,
        stopLossStatus: 'SOFTWARE_MONITORED',
        target1: order.target1,
        target2: order.target2,
        targetStatus: 'PENDING',
        openedAtUtc: order.updatedAtUtc,
        isSimulated: order.isSimulated,
      });
    }
  } else {
    // SELL exit reduces existing long position without flipping short
    const pos = state.paperPositions.find(
      (p) => p.tradingSymbol === order.tradingSymbol && p.remainingQuantity >= order.quantity,
    );
    if (pos) {
      const pnl = Number(((fillPrice - pos.averageEntryPrice) * order.quantity).toFixed(2));
      pos.remainingQuantity -= order.quantity;
      pos.realizedPnlInr = Number((pos.realizedPnlInr + pnl).toFixed(2));
      state.journal.unshift({
        journalId: `jrnl-${Date.now()}`,
        tradeDateIst: new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10),
        brokerId: order.brokerId,
        executionMode: order.executionMode,
        strategySource: order.strategySource,
        index: order.index,
        contract: order.tradingSymbol,
        entryTimeUtc: pos.openedAtUtc,
        exitTimeUtc: order.updatedAtUtc,
        quantity: order.quantity,
        entryPremium: pos.averageEntryPrice,
        exitPremium: fillPrice,
        stopLoss: pos.stopLoss,
        targets: [pos.target1 ?? 0, pos.target2 ?? 0].filter(Boolean),
        realizedPnlInr: Number((pnl - order.estimatedChargesInr).toFixed(2)),
        chargesInr: order.estimatedChargesInr,
        signalEvidence: ['Explicitly confirmed exit order'],
        transcriptExcerpt: null,
        exitReason: pos.remainingQuantity === 0 ? 'MANUAL_COMPLETE_EXIT' : 'PARTIAL_EXIT',
        executionStatus: 'FILLED',
        notes: 'Paper trading simulated fill.',
        isSimulated: true,
      });
      if (pos.remainingQuantity === 0) {
        state.paperPositions = state.paperPositions.filter(
          (p) => p.positionId !== pos.positionId,
        );
      }
    }
  }

  syncMockBrokerFunds();
  persistServerState();
  appendAuditLog(
    'ORDER_CONFIRMED',
    `Confirmed ${order.side} ${order.quantity} ${order.tradingSymbol} @ ₹${fillPrice}`,
    auth.user.email,
  );

  return NextResponse.json({ order, positions: state.paperPositions });
  });
}
