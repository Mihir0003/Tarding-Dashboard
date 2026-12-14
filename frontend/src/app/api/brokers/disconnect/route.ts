import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { AngelOneBrokerAdapter } from '@/lib/server/brokers/angelOne';
import { GrowwBrokerAdapter } from '@/lib/server/brokers/groww';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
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
      { error: 'MockBroker remains reserved for Paper/Test mode.' },
      { status: 400 },
    );
  }

  const adapter = getBrokerAdapter(brokerId);
  if (adapter instanceof GrowwBrokerAdapter || adapter instanceof AngelOneBrokerAdapter) {
    adapter.disconnect();
  }

  state.brokers = state.brokers.map((b) =>
    b.brokerId === brokerId
      ? {
          ...b,
          status: 'NOT_CONNECTED',
          accountIdentifierMasked: null,
          marketDataPermission: false,
          executionPermission: false,
          availableFundsInr: 0,
          availableMarginInr: 0,
          marginUsedInr: 0,
          sessionExpiryUtc: null,
          isActiveExecutionBroker: false,
          isActiveDataProvider: false,
          notes: `Disconnected by user; vaulted session cleared.`,
        }
      : b,
  );

  const fallbackBroker = brokerId === 'groww' ? 'angel_one' : 'groww';
  if (state.activeExecutionBroker === brokerId) {
    state.activeExecutionBroker = isDemoModeEnabled() ? 'mock' : fallbackBroker;
  }
  if (state.activeMarketDataProvider === brokerId) {
    state.activeMarketDataProvider = isDemoModeEnabled() ? 'mock' : fallbackBroker;
  }
  appendAuditLog('BROKER', `Disconnected broker ${brokerId} & cleared vaulted tokens`, auth.user.email);
  persistServerState();

  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    brokers: state.brokers,
  });
}
