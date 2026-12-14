import { NextRequest, NextResponse } from 'next/server';
import {
  getGlobalInstrumentById,
  getMarketSessionSchedule,
} from '@liquidity-intelligence/strategy-engine';
import { fetchGlobalQuoteWithFallback } from '@/lib/server/marketData/providerRouter';
import { getServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
};

export async function GET(req: NextRequest) {
  const instrumentId = req.nextUrl.searchParams.get('instrumentId');
  const watchlistMode = req.nextUrl.searchParams.get('watchlist') === 'true';

  if (watchlistMode) {
    const state = getServerState();
    const sorted = [...state.watchlist].sort((a, b) => a.order - b.order);
    const results = await Promise.all(
      sorted.map(async (item) => {
        const inst = getGlobalInstrumentById(item.instrumentId);
        if (!inst) return null;
        const quoteRes = await fetchGlobalQuoteWithFallback(inst);
        const session = getMarketSessionSchedule(inst.region);
        return {
          watchlistItem: item,
          instrument: inst,
          session,
          ok: quoteRes.ok,
          statusCode: quoteRes.statusCode,
          quote: quoteRes.quote ?? null,
          error: quoteRes.error ?? null,
        };
      }),
    );
    return NextResponse.json(
      {
        items: results.filter(Boolean),
        timestampUtc: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  const targetId = instrumentId ?? getServerState().selectedGlobalInstrumentId;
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
  const instrument = getGlobalInstrumentById(targetId);
  if (!instrument) {
    return NextResponse.json({ error: `Unknown instrument: ${targetId}` }, { status: 404 });
  }

  const session = getMarketSessionSchedule(instrument.region);
  const res = await fetchGlobalQuoteWithFallback(
    instrument,
    undefined,
    preferredExchange,
    providerMode,
  );

  if (!res.ok || !res.quote) {
    return NextResponse.json(
      {
        instrument,
        session,
        status: res.statusCode,
        freshness: res.statusCode === 'AUTHENTICATION_REQUIRED' ? 'AUTHENTICATION_REQUIRED' : 'DATA_UNAVAILABLE',
        isSimulated: false,
        quote: null,
        error: res.error ?? 'DATA_UNAVAILABLE',
      },
      { status: res.statusCode === 'RATE_LIMITED' ? 429 : 503 },
    );
  }

  return NextResponse.json(
    {
      instrument,
      session,
      status: 'OK',
      freshness: res.quote.freshness,
      isSimulated: false,
      quote: res.quote,
    },
    { headers: NO_STORE_HEADERS },
  );
}
