import { NextRequest, NextResponse } from 'next/server';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-funds');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const adapter = getBrokerAdapter(state.activeExecutionBroker);
  const funds = await adapter.getFunds().catch(() => ({
    availableFundsInr: 0,
    marginUsedInr: 0,
    isSimulated: state.activeExecutionBroker === 'mock',
  }));

  return NextResponse.json({
    brokerId: state.activeExecutionBroker,
    availableFundsInr: funds.availableFundsInr,
    marginUsedInr: funds.marginUsedInr,
    allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
    isSimulated: funds.isSimulated,
  });
}
