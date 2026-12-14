import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-funds');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const active = state.brokers.find((b) => b.brokerId === state.activeExecutionBroker);

  return NextResponse.json({
    brokerId: state.activeExecutionBroker,
    availableFundsInr: active?.availableFundsInr ?? 0,
    marginUsedInr: active?.marginUsedInr ?? 0,
    allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
    isSimulated: active?.isSimulated ?? true,
  });
}
