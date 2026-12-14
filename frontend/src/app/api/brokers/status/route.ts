import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-status');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    executionMode: state.executionMode,
    emergencyKillSwitch: state.emergencyKillSwitch,
    brokers: state.brokers,
  });
}
