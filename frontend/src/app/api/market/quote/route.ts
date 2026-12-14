import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbol, IndexSymbolSchema, MarketQuote } from '@liquidity-intelligence/shared-types';
import {
  getDemoGlobalIntelligence,
  getDemoQuote,
} from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function resolveQuote(index: IndexSymbol): Promise<
  { ok: true; quote: MarketQuote } | { ok: false; error: string }
> {
  const state = getServerState();
  const provider = state.activeMarketDataProvider;
  const allowDemo = isDemoModeEnabled() && provider === 'mock';

  if (allowDemo) {
    return { ok: true, quote: getDemoQuote(index) };
  }

  if (provider === 'mock') {
    return {
      ok: false,
      error: 'Demo Mode is disabled and no live market data provider is selected.',
    };
  }

  const adapter = getBrokerAdapter(provider);
  const live = await adapter.getQuote(index).catch(() => null);
  if (live) {
    return { ok: true, quote: live };
  }

  return {
    ok: false,
    error: `Live market data provider (${provider}) failed or is unauthenticated. Silent demo fallback is disabled.`,
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-quote');
  if ('error' in auth) return auth.error;

  const indexParam = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const includeGlobal = req.nextUrl.searchParams.get('global') === 'true';
  const state = getServerState();
  const allowDemo = isDemoModeEnabled() && state.activeMarketDataProvider === 'mock';

  if (indexParam === 'BOTH') {
    const [nifty, sensex] = await Promise.all([
      resolveQuote('NIFTY 50'),
      resolveQuote('SENSEX'),
    ]);
    if (!nifty.ok || !sensex.ok) {
      return NextResponse.json(
        {
          status: 'DATA_UNAVAILABLE',
          freshness: 'STALE',
          isSimulated: false,
          error: !nifty.ok ? nifty.error : !sensex.ok ? sensex.error : 'DATA_UNAVAILABLE',
          quotes: [],
        },
        { status: 503 },
      );
    }
    return NextResponse.json({
      quotes: [nifty.quote, sensex.quote],
      globalIntelligence: includeGlobal && allowDemo ? getDemoGlobalIntelligence() : undefined,
    });
  }

  const parsed = IndexSymbolSchema.safeParse(indexParam);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid index. Use NIFTY 50, SENSEX, or BOTH.' }, { status: 400 });
  }

  const res = await resolveQuote(parsed.data);
  if (!res.ok) {
    return NextResponse.json(
      {
        status: 'DATA_UNAVAILABLE',
        freshness: 'STALE',
        isSimulated: false,
        error: res.error,
        quote: null,
      },
      { status: 503 },
    );
  }

  return NextResponse.json({
    quote: res.quote,
    globalIntelligence: includeGlobal && allowDemo ? getDemoGlobalIntelligence() : undefined,
  });
}
