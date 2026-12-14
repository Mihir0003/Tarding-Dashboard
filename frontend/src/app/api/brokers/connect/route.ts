import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState } from '@/lib/server/store';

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
  }

  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    brokers: state.brokers,
  });
}
