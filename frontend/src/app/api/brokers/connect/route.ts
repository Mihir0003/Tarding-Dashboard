import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { AngelOneBrokerAdapter } from '@/lib/server/brokers/angelOne';
import { GrowwBrokerAdapter } from '@/lib/server/brokers/groww';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const ConnectSchema = z.object({
  brokerId: BrokerIdSchema,
  setAsActiveExecution: z.boolean().optional(),
  setAsActiveMarketData: z.boolean().optional(),
  credentials: z
    .object({
      apiKey: z.string().min(4).max(512).optional(),
      apiSecret: z.string().min(4).max(512).optional(),
      accessToken: z.string().min(8).max(4096).optional(),
      clientCode: z.string().min(2).max(64).optional(),
      mpin: z.string().min(2).max(64).optional(),
      totp: z.string().regex(/^\d{6}$/).optional(),
      totpSecret: z.string().min(8).max(128).optional(),
      staticIp: z.string().min(7).max(64).optional(),
    })
    .optional(),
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
  const { brokerId, setAsActiveExecution, setAsActiveMarketData, credentials } = parsed.data;

  if (brokerId === 'mock' && !isDemoModeEnabled() && process.env.NODE_ENV !== 'test') {
    return NextResponse.json(
      { error: 'MockBroker cannot be enabled as a live production execution broker.' },
      { status: 403 },
    );
  }

  if (brokerId === 'groww') {
    const adapter = getBrokerAdapter('groww') as GrowwBrokerAdapter;
    const result = credentials
      ? await adapter.connectWithCredentials(credentials)
      : await adapter.validateSession().then((s) => ({
          ok: s.valid,
          status: s.status ?? 'SESSION_EXPIRED',
          reason: s.reason,
        }));

    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            result.reason ??
            'Groww Trade API verification failed. Configure official GROWW_API_KEY / GROWW_ACCESS_TOKEN or check session expiry (06:00 IST reset).',
          status: result.status,
          requiresCredentials: true,
          brokerId: 'groww',
        },
        { status: result.status === 'CONFIGURATION_REQUIRED' ? 412 : 401 },
      );
    }
  }

  if (brokerId === 'angel_one') {
    const adapter = getBrokerAdapter('angel_one') as AngelOneBrokerAdapter;
    const result = credentials
      ? await adapter.connectWithCredentials(credentials)
      : await adapter.validateSession().then((s) => ({
          ok: s.valid,
          status: s.status ?? 'SESSION_EXPIRED',
          reason: s.reason,
        }));

    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            result.reason ??
            'Angel One SmartAPI authentication failed. Verify SmartAPI Key, Client Code, PIN, TOTP, and Static IP.',
          status: result.status,
          requiresCredentials: true,
          brokerId: 'angel_one',
        },
        { status: result.status === 'CONFIGURATION_REQUIRED' ? 412 : 401 },
      );
    }
  }

  if (setAsActiveExecution) {
    state.activeExecutionBroker = brokerId;
    state.brokers = state.brokers.map((b) => ({
      ...b,
      isActiveExecutionBroker: b.brokerId === brokerId,
    }));
    appendAuditLog('BROKER', `Active execution broker verified & switched to ${brokerId}`, auth.user.email);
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
  const exists = state.brokers.some((b) => b.brokerId === brokerId);
  state.brokers = exists
    ? state.brokers.map((b) => (b.brokerId === brokerId ? updatedStatus : b))
    : [...state.brokers, updatedStatus];
  persistServerState();

  return NextResponse.json({
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    broker: updatedStatus,
    brokers: state.brokers,
    capabilities: getBrokerAdapter(brokerId).getCapabilities(),
  });
}
