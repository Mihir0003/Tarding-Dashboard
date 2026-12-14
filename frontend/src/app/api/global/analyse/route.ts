import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { TimeframeSchema } from '@liquidity-intelligence/shared-types';
import {
  analyseGlobalInstrument,
  getGlobalInstrumentById,
  getMarketSessionSchedule,
} from '@liquidity-intelligence/strategy-engine';
import { fetchGlobalCandlesWithFallback } from '@/lib/server/marketData/providerRouter';
import { getServerState } from '@/lib/server/store';

const GlobalAnalyseSchema = z.object({
  instrumentId: z.string().min(2).optional(),
  timeframe: TimeframeSchema.default('15m'),
  higherTimeframe: TimeframeSchema.default('1h'),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = GlobalAnalyseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const targetId = parsed.data.instrumentId ?? getServerState().selectedGlobalInstrumentId;
  const instrument = getGlobalInstrumentById(targetId);
  if (!instrument) {
    return NextResponse.json({ error: `Unknown instrument: ${targetId}` }, { status: 404 });
  }

  const session = getMarketSessionSchedule(instrument.region);
  const [ltfRes, htfRes] = await Promise.all([
    fetchGlobalCandlesWithFallback(instrument, parsed.data.timeframe, 140),
    fetchGlobalCandlesWithFallback(instrument, parsed.data.higherTimeframe, 80),
  ]);

  const analysis = analyseGlobalInstrument({
    instrument,
    timeframe: parsed.data.timeframe,
    higherTimeframe: parsed.data.higherTimeframe,
    candles: ltfRes.candles,
    htfCandles: htfRes.candles,
    providerName: ltfRes.provider,
    freshness: ltfRes.ok ? ltfRes.freshness : ltfRes.freshness,
    marketSession: session.phase,
  });

  return NextResponse.json({
    instrument,
    session,
    analysis,
    error: ltfRes.ok ? null : ltfRes.error ?? 'DATA_UNAVAILABLE',
  });
}
