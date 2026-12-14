import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbolSchema } from '@liquidity-intelligence/shared-types';
import { getDemoOptionChain } from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-option-chain');
  if ('error' in auth) return auth.error;

  const indexRaw = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const parsed = IndexSymbolSchema.safeParse(indexRaw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid index.' }, { status: 400 });
  }

  const state = getServerState();
  const provider = state.activeMarketDataProvider;

  if (isDemoModeEnabled() && provider === 'mock') {
    return NextResponse.json(getDemoOptionChain(parsed.data));
  }

  if (provider !== 'mock') {
    const liveChain = await getBrokerAdapter(provider)
      .getOptionChain(parsed.data)
      .catch(() => null);
    if (liveChain) {
      return NextResponse.json(liveChain);
    }
  }

  return NextResponse.json(
    {
      index: parsed.data,
      status: 'DATA_UNAVAILABLE',
      freshness: 'STALE',
      isSimulated: false,
      error: `Live option chain unavailable from provider (${provider}). Silent demo fallback is disabled.`,
      rows: [],
    },
    { status: 503 },
  );
}
