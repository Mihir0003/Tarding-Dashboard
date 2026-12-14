import { NextRequest, NextResponse } from 'next/server';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-funds');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  if (state.activeExecutionBroker === 'mock') {
    const adapter = getBrokerAdapter('mock');
    const funds = await adapter.getFunds();
    return NextResponse.json({
      brokerId: 'mock',
      availableFundsInr: funds.availableFundsInr,
      marginUsedInr: funds.marginUsedInr,
      allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
      isSimulated: true,
      connected: true,
    });
  }

  const adapter = getBrokerAdapter(state.activeExecutionBroker);
  const session = await adapter.validateSession();
  if (!session.valid) {
    return NextResponse.json({
      brokerId: state.activeExecutionBroker,
      availableFundsInr: null,
      marginUsedInr: null,
      allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
      isSimulated: false,
      connected: false,
      status: 'NOT_CONNECTED',
    });
  }
  const funds = await adapter.getFunds().catch(() => null);
  return NextResponse.json({
    brokerId: state.activeExecutionBroker,
    availableFundsInr: funds ? funds.availableFundsInr : null,
    marginUsedInr: funds ? funds.marginUsedInr : null,
    allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
    isSimulated: false,
    connected: Boolean(funds),
    status: funds ? 'CONNECTED' : 'DATA_UNAVAILABLE',
  });
}
