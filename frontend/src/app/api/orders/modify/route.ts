import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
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
    const pos = state.paperPositions.find((p) => p.positionId === parsed.data.positionId);
    if (!pos) {
      return NextResponse.json({ error: 'Position not found.' }, { status: 404 });
    }
    if (parsed.data.moveStopToBreakeven) {
      pos.stopLoss = pos.averageEntryPrice;
    } else if (parsed.data.stopLoss !== undefined) {
      pos.stopLoss = parsed.data.stopLoss;
    }
    appendAuditLog(
      'POSITION_MODIFY',
      `Updated SL on ${pos.tradingSymbol} to ₹${pos.stopLoss}`,
      auth.user.email,
    );
    await persistServerState();
    return NextResponse.json({ position: pos });
  }

  if (parsed.data.orderId) {
    const order = state.paperOrders.find((o) => o.orderId === parsed.data.orderId);
    if (!order) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }
    if (parsed.data.limitPrice !== undefined) order.limitPrice = parsed.data.limitPrice;
    if (parsed.data.stopLoss !== undefined) order.stopLoss = parsed.data.stopLoss;
    order.updatedAtUtc = new Date().toISOString();
    appendAuditLog('ORDER_MODIFY', `Modified order ${order.orderId}`, auth.user.email);
    await persistServerState();
    return NextResponse.json({ order });
  }

  return NextResponse.json({ error: 'Specify orderId or positionId.' }, { status: 400 });
}
