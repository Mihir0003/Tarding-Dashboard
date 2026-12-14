import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const ReconcileSchema = z.object({
  orderId: z.string().min(4),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-reconcile');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = ReconcileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const order =
    state.liveOrders.find((o) => o.orderId === parsed.data.orderId) ??
    state.paperOrders.find((o) => o.orderId === parsed.data.orderId);

  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  const adapter = getBrokerAdapter(order.brokerId);
  const res = await adapter.reconcileOrder(order);

  order.status = res.status;
  order.filledQuantity = res.filledQuantity;
  order.averageFillPrice = res.averageFillPrice;
  if (res.brokerOrderId) order.brokerOrderId = res.brokerOrderId;
  order.updatedAtUtc = new Date().toISOString();
  persistServerState();

  appendAuditLog(
    'ORDER_RECONCILE',
    `Reconciled ${order.orderId} (${order.brokerId}) -> ${res.status}`,
    auth.user.email,
  );

  return NextResponse.json({ order, reconciliation: res });
}
