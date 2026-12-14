import { NextRequest, NextResponse } from 'next/server';
import { BacktestRequestSchema } from '@liquidity-intelligence/shared-types';
import {
  generateDemoCandles,
  runBacktest,
} from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { checkPineSourceFiles } from '@/lib/server/store';

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'strategy-backtest');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = BacktestRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const candles = generateDemoCandles(parsed.data.index, parsed.data.timeframe, 220);
  const pineFiles = checkPineSourceFiles();
  const result = runBacktest({
    request: parsed.data,
    candles,
    ...pineFiles,
  });

  return NextResponse.json(result);
}
