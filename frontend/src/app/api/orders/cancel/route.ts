import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const CancelSchema = z.object({
  orderId: z.string().min(4),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-cancel');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = CancelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const order =
    state.paperOrders.find((o) => o.orderId === parsed.data.orderId) ??
    state.liveOrders.find((o) => o.orderId === parsed.data.orderId);

  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  if (order.status === 'FILLED' || order.status === 'CANCELLED') {
    return NextResponse.json(
      { error: `Cannot cancel order in ${order.status} state.` },
      { status: 409 },
    );
  }

  // For live broker orders that already reached the broker, execute genuine API cancel first
  if (
    order.executionMode === 'CONFIRMED_LIVE' &&
    order.brokerId !== 'mock' &&
    order.status !== 'AWAITING_CONFIRMATION' &&
    order.brokerOrderId
  ) {
    const adapter = getBrokerAdapter(order.brokerId);
    const res = await adapter.cancelOrder(order.brokerOrderId);
    if (!res.success) {
      return NextResponse.json(
        { error: res.message, brokerResult: res },
        { status: 502 },
      );
    }
  }

  order.status = 'CANCELLED';
  order.updatedAtUtc = new Date().toISOString();
  appendAuditLog('ORDER_CANCEL', `Cancelled order ${order.orderId} (${order.brokerId})`, auth.user.email);
  persistServerState();

  return NextResponse.json({ order });
}
