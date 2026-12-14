import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const DisconnectSchema = z.object({
  brokerId: BrokerIdSchema,
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-disconnect');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = DisconnectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const { brokerId } = parsed.data;
  if (brokerId === 'mock') {
    return NextResponse.json(
      { error: 'MockBroker remains available for Demo/Paper Trading.' },
      { status: 400 },
    );
  }

  state.brokers = state.brokers.map((b) =>
    b.brokerId === brokerId
      ? {
          ...b,
          status: 'DISCONNECTED',
          isActiveExecutionBroker: false,
          isActiveDataProvider: false,
        }
      : b,
  );
  if (state.activeExecutionBroker === brokerId) {
    state.activeExecutionBroker = 'mock';
  }
  if (state.activeMarketDataProvider === brokerId) {
    state.activeMarketDataProvider = 'mock';
  }
  appendAuditLog('BROKER', `Disconnected broker ${brokerId}`, auth.user.email);
  await persistServerState();

  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    brokers: state.brokers,
  });
}
