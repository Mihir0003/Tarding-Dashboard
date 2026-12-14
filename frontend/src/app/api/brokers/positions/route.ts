import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-positions');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const mode = req.nextUrl.searchParams.get('mode');
  const includeReal = mode === 'CONFIRMED_LIVE';

  const positions = includeReal ? state.livePositions : state.paperPositions;
  const totalUnrealizedPnlInr = Number(
    positions.reduce((s, p) => s + p.unrealizedPnlInr, 0).toFixed(2),
  );
  const totalRealizedPnlInr = Number(
    positions.reduce((s, p) => s + p.realizedPnlInr, 0).toFixed(2),
  );

  return NextResponse.json({
    executionMode: includeReal ? 'CONFIRMED_LIVE' : 'PAPER_TRADING',
    positions,
    totalUnrealizedPnlInr,
    totalRealizedPnlInr,
  });
}
