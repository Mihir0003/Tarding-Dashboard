import { NextRequest, NextResponse } from 'next/server';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-funds');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const requestedBroker = req.nextUrl.searchParams.get('brokerId');
  const parsedBroker = requestedBroker ? BrokerIdSchema.safeParse(requestedBroker) : null;
  const brokerId =
    parsedBroker && parsedBroker.success ? parsedBroker.data : state.activeExecutionBroker;

  if (brokerId === 'mock') {
    const adapter = getBrokerAdapter('mock');
    const funds = await adapter.getFunds();
    return NextResponse.json({
      brokerId: 'mock',
      availableFundsInr: funds.availableFundsInr,
      availableMarginInr: funds.availableFundsInr,
      marginUsedInr: funds.marginUsedInr,
      allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
      isSimulated: true,
      connected: true,
      status: 'CONNECTED',
    });
  }

  const adapter = getBrokerAdapter(brokerId);
  const session = await adapter.validateSession();
  if (!session.valid) {
    return NextResponse.json({
      brokerId,
      availableFundsInr: null,
      availableMarginInr: null,
      marginUsedInr: null,
      allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
      isSimulated: false,
      connected: false,
      status: session.status ?? 'NOT_CONNECTED',
      error: session.reason ?? 'Broker session invalid or not connected.',
    });
  }

  try {
    const funds = await adapter.getFunds();
    return NextResponse.json({
      brokerId,
      availableFundsInr: funds.availableFundsInr,
      availableMarginInr: funds.availableMarginInr ?? funds.availableFundsInr,
      marginUsedInr: funds.marginUsedInr,
      allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
      isSimulated: false,
      connected: true,
      status: 'CONNECTED_READ_ONLY',
      lastSyncUtc: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json({
      brokerId,
      availableFundsInr: null,
      availableMarginInr: null,
      marginUsedInr: null,
      allocatedTradingCapitalInr: state.riskSettings.allocatedTradingCapitalInr,
      isSimulated: false,
      connected: false,
      status: 'CONNECTION_FAILED',
      error: err instanceof Error ? err.message : 'Unable to fetch broker funds.',
    });
  }
}
