import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { AngelOneBrokerAdapter } from '@/lib/server/brokers/angelOne';
import { GrowwBrokerAdapter } from '@/lib/server/brokers/groww';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const ConnectSchema = z.object({
  brokerId: BrokerIdSchema,
  setAsActiveExecution: z.boolean().optional(),
  setAsActiveMarketData: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-connect');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = ConnectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const { brokerId, setAsActiveExecution, setAsActiveMarketData } = parsed.data;

  // Never fabricate real broker authentication without configured official credentials
  if (brokerId === 'groww' && !process.env.GROWW_ACCESS_TOKEN && !process.env.GROWW_API_KEY) {
    return NextResponse.json(
      {
        error:
          'Groww Trading API credentials are not configured in server environment variables. Never enter personal passwords in an imitation form; configure official GROWW_API_KEY / GROWW_ACCESS_TOKEN first.',
        requiresCredentials: true,
        brokerId: 'groww',
      },
      { status: 412 },
    );
  }

  if (
    brokerId === 'angel_one' &&
    (!process.env.ANGEL_ONE_API_KEY || !process.env.ANGEL_ONE_CLIENT_CODE)
  ) {
    return NextResponse.json(
      {
        error:
          'Angel One SmartAPI credentials (ANGEL_ONE_API_KEY, ANGEL_ONE_CLIENT_CODE, MPIN, TOTP, Static IP) are not configured on the server.',
        requiresCredentials: true,
        brokerId: 'angel_one',
      },
      { status: 412 },
    );
  }

  if (brokerId === 'groww') {
    const adapter = getBrokerAdapter('groww') as GrowwBrokerAdapter;
    const sessionCheck = await adapter.validateSession();
    if (!sessionCheck.valid) {
      return NextResponse.json(
        {
          error:
            sessionCheck.reason ??
            'Groww session validation failed. Verify GROWW_API_KEY / GROWW_ACCESS_TOKEN and subscription.',
          requiresCredentials: true,
          brokerId: 'groww',
        },
        { status: 503 },
      );
    }
  }

  if (brokerId === 'angel_one') {
    const adapter = getBrokerAdapter('angel_one') as AngelOneBrokerAdapter;
    const sessionCheck = await adapter.validateSession();
    if (!sessionCheck.valid) {
      return NextResponse.json(
        {
          error:
            sessionCheck.reason ??
            'Angel One SmartAPI session validation failed. Verify SmartAPI credentials, TOTP, and static IP.',
          requiresCredentials: true,
          brokerId: 'angel_one',
        },
        { status: 503 },
      );
    }
  }

  if (setAsActiveExecution) {
    state.activeExecutionBroker = brokerId;
    state.brokers = state.brokers.map((b) => ({
      ...b,
      isActiveExecutionBroker: b.brokerId === brokerId,
    }));
    appendAuditLog('BROKER', `Active execution broker switched to ${brokerId}`, auth.user.email);
  }

  if (setAsActiveMarketData) {
    state.activeMarketDataProvider = brokerId;
    state.brokers = state.brokers.map((b) => ({
      ...b,
      isActiveDataProvider: b.brokerId === brokerId,
    }));
    appendAuditLog('BROKER', `Active market data provider switched to ${brokerId}`, auth.user.email);
  }

  const updatedStatus = await getBrokerAdapter(brokerId).getStatus();
  state.brokers = state.brokers.map((b) => (b.brokerId === brokerId ? updatedStatus : b));
  await persistServerState();

  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    brokers: state.brokers,
    capabilities: getBrokerAdapter(brokerId).getCapabilities(),
  });
}
