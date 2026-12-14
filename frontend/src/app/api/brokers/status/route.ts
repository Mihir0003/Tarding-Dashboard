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
  const [mockStatus, growwStatus, angelStatus, growwCompliance, angelCompliance] =
    await Promise.all([
      getBrokerAdapter('mock').getStatus(),
      getBrokerAdapter('groww').getStatus(),
      getBrokerAdapter('angel_one').getStatus(),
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
    compliance: {
      groww: growwCompliance,
      angel_one: angelCompliance,
    },
  });
}
