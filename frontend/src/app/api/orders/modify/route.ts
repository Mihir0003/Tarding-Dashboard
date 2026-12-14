import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const ModifySchema = z.object({
  orderId: z.string().optional(),
  positionId: z.string().optional(),
  stopLoss: z.number().nonnegative().optional(),
  limitPrice: z.number().positive().optional(),
  moveStopToBreakeven: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-modify');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = ModifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();

  if (parsed.data.positionId) {
    const paperPos = state.paperPositions.find((p) => p.positionId === parsed.data.positionId);
    const livePos = state.livePositions.find((p) => p.positionId === parsed.data.positionId);
    const pos = paperPos ?? livePos;
    if (!pos) {
      return NextResponse.json({ error: 'Position not found.' }, { status: 404 });
    }
    if (parsed.data.moveStopToBreakeven) {
      pos.stopLoss = pos.averageEntryPrice;
    } else if (parsed.data.stopLoss !== undefined) {
      pos.stopLoss = parsed.data.stopLoss;
    }
    // Live positions track stop loss in application metadata unless a broker SL order is explicitly placed
    if (livePos) {
      pos.stopLossStatus = 'SOFTWARE_MONITORED';
    }
    appendAuditLog(
      'POSITION_MODIFY',
      `Updated monitored SL on ${pos.tradingSymbol} (${pos.executionMode}) to ₹${pos.stopLoss}`,
      auth.user.email,
    );
    persistServerState();
    return NextResponse.json({ position: pos });
  }

  if (parsed.data.orderId) {
    const order =
      state.paperOrders.find((o) => o.orderId === parsed.data.orderId) ??
      state.liveOrders.find((o) => o.orderId === parsed.data.orderId);
    if (!order) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }

    if (
      order.executionMode === 'CONFIRMED_LIVE' &&
      order.brokerId !== 'mock' &&
      order.status !== 'AWAITING_CONFIRMATION' &&
      order.brokerOrderId
    ) {
      const adapter = getBrokerAdapter(order.brokerId);
      const res = await adapter.modifyOrder(order.brokerOrderId, {
        limitPrice: parsed.data.limitPrice,
        stopLoss: parsed.data.stopLoss,
      });
      if (!res.success) {
        return NextResponse.json(
          { error: res.message, brokerResult: res },
          { status: 502 },
        );
      }
    }

    if (parsed.data.limitPrice !== undefined) order.limitPrice = parsed.data.limitPrice;
    if (parsed.data.stopLoss !== undefined) order.stopLoss = parsed.data.stopLoss;
    order.updatedAtUtc = new Date().toISOString();
    appendAuditLog('ORDER_MODIFY', `Modified order ${order.orderId} (${order.brokerId})`, auth.user.email);
    persistServerState();
    return NextResponse.json({ order });
  }

  return NextResponse.json({ error: 'Specify orderId or positionId.' }, { status: 400 });
}
