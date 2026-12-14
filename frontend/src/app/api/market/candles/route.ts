import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbolSchema, TimeframeSchema } from '@liquidity-intelligence/shared-types';
import {
  computeIndicatorSnapshot,
  generateDemoCandles,
} from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-candles');
  if ('error' in auth) return auth.error;

  const indexRaw = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const tfRaw = req.nextUrl.searchParams.get('timeframe') ?? '5m';
  const count = Math.min(300, Math.max(40, Number(req.nextUrl.searchParams.get('count') ?? 140)));

  const parsedIndex = IndexSymbolSchema.safeParse(indexRaw);
  const parsedTf = TimeframeSchema.safeParse(tfRaw);
  if (!parsedIndex.success || !parsedTf.success) {
    return NextResponse.json({ error: 'Invalid index or timeframe parameter.' }, { status: 400 });
  }

  const candles = generateDemoCandles(parsedIndex.data, parsedTf.data, count);
  const indicators = computeIndicatorSnapshot(candles, 5);

  return NextResponse.json({
    index: parsedIndex.data,
    timeframe: parsedTf.data,
    freshness: 'DEMO',
    sourceLabel: 'Demo Synthetic Feed',
    isSimulated: true,
    candles,
    indicators,
  });
}
