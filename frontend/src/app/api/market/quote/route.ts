import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbol, IndexSymbolSchema, MarketQuote } from '@liquidity-intelligence/shared-types';
import {
  getDemoGlobalIntelligence,
  getDemoQuote,
} from '@liquidity-intelligence/strategy-engine';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

async function resolveQuote(index: IndexSymbol): Promise<MarketQuote> {
  const state = getServerState();
  if (state.activeMarketDataProvider !== 'mock') {
    const adapter = getBrokerAdapter(state.activeMarketDataProvider);
    const live = await adapter.getQuote(index).catch(() => null);
    if (live) return live;
  }
  return getDemoQuote(index);
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-quote');
  if ('error' in auth) return auth.error;

  const indexParam = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const includeGlobal = req.nextUrl.searchParams.get('global') === 'true';

  if (indexParam === 'BOTH') {
    const [nifty, sensex] = await Promise.all([
      resolveQuote('NIFTY 50'),
      resolveQuote('SENSEX'),
    ]);
    return NextResponse.json({
      quotes: [nifty, sensex],
      globalIntelligence: includeGlobal ? getDemoGlobalIntelligence() : undefined,
    });
  }

  const parsed = IndexSymbolSchema.safeParse(indexParam);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid index. Use NIFTY 50, SENSEX, or BOTH.' }, { status: 400 });
  }

  return NextResponse.json({
    quote: await resolveQuote(parsed.data),
    globalIntelligence: includeGlobal ? getDemoGlobalIntelligence() : undefined,
  });
}
