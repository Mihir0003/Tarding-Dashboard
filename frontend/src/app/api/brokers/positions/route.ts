import { NextRequest, NextResponse } from 'next/server';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState, persistServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-positions');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const mode = req.nextUrl.searchParams.get('mode');
  const requestedBroker = req.nextUrl.searchParams.get('brokerId');
  const parsedBroker = requestedBroker ? BrokerIdSchema.safeParse(requestedBroker) : null;
  const brokerId =
    parsedBroker && parsedBroker.success ? parsedBroker.data : state.activeExecutionBroker;
  const includeReal = mode === 'CONFIRMED_LIVE';

  let positions = state.paperPositions;
  if (includeReal) {
    if (brokerId === 'mock') {
      positions = state.livePositions;
    } else {
      const adapter = getBrokerAdapter(brokerId);
      const session = await adapter.validateSession();
      if (!session.valid) {
        return NextResponse.json(
          {
            error: `Live positions unavailable for ${brokerId}: ${session.reason ?? 'Session invalid or not configured'}`,
            code: session.status ?? 'DATA_UNAVAILABLE',
            brokerId,
            positions: [],
          },
          { status: 503 },
        );
      }
      positions = await adapter.getPositions();
      state.livePositions = positions;
      persistServerState();
    }
  }

  const totalUnrealizedPnlInr = Number(
    positions.reduce((s, p) => s + p.unrealizedPnlInr, 0).toFixed(2),
  );
  const totalRealizedPnlInr = Number(
    positions.reduce((s, p) => s + p.realizedPnlInr, 0).toFixed(2),
  );

  return NextResponse.json({
    brokerId,
    executionMode: includeReal ? 'CONFIRMED_LIVE' : 'PAPER_TRADING',
    positions,
    totalUnrealizedPnlInr,
    totalRealizedPnlInr,
  });
}
