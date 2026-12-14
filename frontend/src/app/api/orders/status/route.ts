import { NextRequest, NextResponse } from 'next/server';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-status');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const mode = req.nextUrl.searchParams.get('mode');
  if (mode !== 'CONFIRMED_LIVE') {
    return NextResponse.json({
      executionMode: 'PAPER_TRADING',
      orders: state.paperOrders,
    });
  }

  // Merge live broker order book from authoritative broker API alongside local audit tickets
  let merged = [...state.liveOrders];
  if (state.activeExecutionBroker !== 'mock') {
    const adapter = getBrokerAdapter(state.activeExecutionBroker);
    const session = await adapter.validateSession().catch(() => ({ valid: false }));
    if (session.valid) {
      const brokerOrders = await adapter.getOrders().catch(() => []);
      const seenBrokerIds = new Set(
        brokerOrders.map((o) => o.brokerOrderId ?? o.orderId).filter(Boolean),
      );
      const localUnmerged = state.liveOrders.filter(
        (o) => !seenBrokerIds.has(o.brokerOrderId ?? o.orderId),
      );
      merged = [...brokerOrders, ...localUnmerged];
    }
  }

  return NextResponse.json({
    executionMode: 'CONFIRMED_LIVE',
    brokerId: state.activeExecutionBroker,
    orders: merged,
  });
}
