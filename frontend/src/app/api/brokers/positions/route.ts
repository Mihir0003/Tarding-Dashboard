import { NextRequest, NextResponse } from 'next/server';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-positions');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const mode = req.nextUrl.searchParams.get('mode');
  const includeReal = mode === 'CONFIRMED_LIVE';

  let positions = state.paperPositions;
  if (includeReal) {
    if (state.activeExecutionBroker === 'mock') {
      positions = state.livePositions;
    } else {
      const adapter = getBrokerAdapter(state.activeExecutionBroker);
      const session = await adapter.validateSession();
      if (!session.valid) {
        return NextResponse.json(
          {
            error: `Live positions unavailable for ${state.activeExecutionBroker}: ${session.reason ?? 'Session invalid or not configured'}`,
            code: 'DATA_UNAVAILABLE',
            brokerId: state.activeExecutionBroker,
            positions: [],
          },
          { status: 503 },
        );
      }
      positions = await adapter.getPositions();
    }
  }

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
