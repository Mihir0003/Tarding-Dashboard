import { NextRequest, NextResponse } from 'next/server';
import { TimeframeSchema } from '@liquidity-intelligence/shared-types';
import {
  computeIndicatorSnapshot,
  getGlobalInstrumentById,
  getMarketSessionSchedule,
} from '@liquidity-intelligence/strategy-engine';
import { fetchGlobalCandlesWithFallback } from '@/lib/server/marketData/providerRouter';
import { getServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const instrumentId =
    req.nextUrl.searchParams.get('instrumentId') ?? getServerState().selectedGlobalInstrumentId;
  const preferredExchange = req.nextUrl.searchParams.get('exchange') ?? undefined;
  const rawMode = req.nextUrl.searchParams.get('providerMode');
  const providerMode =
    rawMode === 'AUTO_FALLBACK'
      ? 'AUTO_FALLBACK'
      : rawMode === 'STRICT_EXCHANGE'
        ? 'STRICT_EXCHANGE'
        : preferredExchange
          ? 'STRICT_EXCHANGE'
          : 'AUTO_FALLBACK';
  const tfRaw = req.nextUrl.searchParams.get('timeframe') ?? '15m';
  const count = Math.min(300, Math.max(30, Number(req.nextUrl.searchParams.get('count') ?? 140)));

  const parsedTf = TimeframeSchema.safeParse(tfRaw);
  if (!parsedTf.success) {
    return NextResponse.json({ error: 'Invalid timeframe.' }, { status: 400 });
  }

  const instrument = getGlobalInstrumentById(instrumentId);
  if (!instrument) {
    return NextResponse.json({ error: `Unknown instrument: ${instrumentId}` }, { status: 404 });
  }

  const session = getMarketSessionSchedule(instrument.region);
  const [candleRes, dailyRes] = await Promise.all([
    fetchGlobalCandlesWithFallback(
      instrument,
      parsedTf.data,
      count,
      undefined,
      preferredExchange,
      providerMode,
    ),
    parsedTf.data === '1d'
      ? Promise.resolve(null)
      : fetchGlobalCandlesWithFallback(
          instrument,
          '1d',
          5,
          undefined,
          preferredExchange,
          providerMode,
        ),
  ]);
  const state = getServerState();
  const drawings = state.drawings.filter(
    (d) => d.instrumentId === instrument.id && d.timeframe === parsedTf.data,
  );

  if (!candleRes.ok || candleRes.candles.length === 0) {
    return NextResponse.json(
      {
        instrument,
        timeframe: parsedTf.data,
        session,
        status: candleRes.statusCode,
        freshness: candleRes.freshness,
        provider: candleRes.provider,
        isDelayed: candleRes.isDelayed,
        isSimulated: false,
        candles: [],
        indicators: null,
        drawings,
        error: candleRes.error ?? 'DATA_UNAVAILABLE',
      },
      { status: candleRes.statusCode === 'RATE_LIMITED' ? 429 : 503 },
    );
  }

  const snap = computeIndicatorSnapshot(candleRes.candles, 5);
  const indicators = {
    ...snap,
    vwapAvailable: instrument.hasReliableVolume && snap.vwapAvailable,
    vwap: instrument.hasReliableVolume ? snap.vwap : candleRes.candles.map(() => null),
  };

  const dailySource = parsedTf.data === '1d' ? candleRes.candles : dailyRes?.candles ?? [];
  const latestDailyBar = dailySource[dailySource.length - 1];
  const prevDailyBar = dailySource.length >= 2 ? dailySource[dailySource.length - 2] : null;
  const dailyReference = latestDailyBar
    ? {
        dailyOpenPrice: latestDailyBar.open,
        dailyHighPrice: latestDailyBar.high,
        dailyLowPrice: latestDailyBar.low,
        dailyOpenTimestampUtc: new Date(latestDailyBar.time * 1000).toISOString(),
        prevDailyClose: prevDailyBar ? prevDailyBar.close : null,
      }
    : null;

  return NextResponse.json(
    {
      instrument,
      timeframe: parsedTf.data,
      session,
      status: 'OK',
      freshness: candleRes.freshness,
      provider: candleRes.provider,
      isDelayed: candleRes.isDelayed,
      isSimulated: false,
      candles: candleRes.candles,
      dailyReference,
      indicators,
      drawings,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    },
  );
}
