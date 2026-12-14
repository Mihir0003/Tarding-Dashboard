import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbolSchema } from '@liquidity-intelligence/shared-types';
import {
  getDemoGlobalIntelligence,
  getDemoQuote,
} from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-quote');
  if ('error' in auth) return auth.error;

  const indexParam = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const includeGlobal = req.nextUrl.searchParams.get('global') === 'true';

  if (indexParam === 'BOTH') {
    return NextResponse.json({
      quotes: [getDemoQuote('NIFTY 50'), getDemoQuote('SENSEX')],
      globalIntelligence: includeGlobal ? getDemoGlobalIntelligence() : undefined,
    });
  }

  const parsed = IndexSymbolSchema.safeParse(indexParam);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid index. Use NIFTY 50, SENSEX, or BOTH.' }, { status: 400 });
  }

  return NextResponse.json({
    quote: getDemoQuote(parsed.data),
    globalIntelligence: includeGlobal ? getDemoGlobalIntelligence() : undefined,
  });
}
