import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BrokerIdSchema } from '@liquidity-intelligence/shared-types';
import { isBrokerStatusConnected } from '@/lib/server/brokers/credentialVault';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';

const TestSchema = z.object({
  brokerId: BrokerIdSchema,
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'brokers-test');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = TestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const adapter = getBrokerAdapter(parsed.data.brokerId);
  const t0 = performance.now();
  const summary = await adapter.getStatus();
  const profile = isBrokerStatusConnected(summary.status)
    ? await adapter.getAccountProfile().catch(() => null)
    : null;
  const latencyMs = Number((performance.now() - t0).toFixed(2));

  return NextResponse.json({
    ok: isBrokerStatusConnected(summary.status),
    brokerId: parsed.data.brokerId,
    status: summary.status,
    latencyMs,
    accountIdentifierMasked: summary.accountIdentifierMasked ?? null,
    segments: profile?.segments ?? [],
    availableFundsInr: summary.availableFundsInr,
    availableMarginInr: summary.availableMarginInr ?? summary.availableFundsInr,
    marginUsedInr: summary.marginUsedInr,
    sessionExpiryUtc: summary.sessionExpiryUtc,
    staticIpConfigured: summary.staticIpConfigured,
    marketDataPermission: summary.marketDataPermission,
    executionPermission: summary.executionPermission,
    error: summary.lastError ?? (isBrokerStatusConnected(summary.status) ? null : summary.notes),
  });
}
