import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'orders-status');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const mode = req.nextUrl.searchParams.get('mode');
  const orders = mode === 'CONFIRMED_LIVE' ? state.liveOrders : state.paperOrders;

  return NextResponse.json({
    executionMode: mode === 'CONFIRMED_LIVE' ? 'CONFIRMED_LIVE' : 'PAPER_TRADING',
    orders,
  });
}
