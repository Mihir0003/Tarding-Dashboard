import { NextRequest, NextResponse } from 'next/server';
import {
  evaluateLiveComplianceChecklist,
  getBrokerAdapter,
} from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-status');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const mockAdapter = getBrokerAdapter('mock');
  const growwAdapter = getBrokerAdapter('groww');
  const angelAdapter = getBrokerAdapter('angel_one');

  const [mockStatus, growwStatus, angelStatus, growwCompliance, angelCompliance] =
    await Promise.all([
      mockAdapter.getStatus(),
      growwAdapter.getStatus(),
      angelAdapter.getStatus(),
      evaluateLiveComplianceChecklist({ brokerId: 'groww' }),
      evaluateLiveComplianceChecklist({ brokerId: 'angel_one' }),
    ]);

  state.brokers = [mockStatus, growwStatus, angelStatus];

  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    executionMode: state.executionMode,
    emergencyKillSwitch: state.emergencyKillSwitch,
    brokers: state.brokers,
    capabilities: {
      mock: mockAdapter.getCapabilities(),
      groww: growwAdapter.getCapabilities(),
      angel_one: angelAdapter.getCapabilities(),
    },
    compliance: {
      groww: growwCompliance,
      angel_one: angelCompliance,
    },
  });
}
