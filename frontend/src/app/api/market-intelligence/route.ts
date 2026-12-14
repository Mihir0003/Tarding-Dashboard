import { NextResponse } from 'next/server';
import {
  getGlobalInstrumentById,
  getMarketSessionSchedule,
} from '@liquidity-intelligence/strategy-engine';
import { fetchGlobalQuoteWithFallback } from '@/lib/server/marketData/providerRouter';

const BENCHMARK_IDS = [
  'CRYPTO:BTCUSD',
  'CRYPTO:ETHUSD',
  'CRYPTO:SOLUSD',
  'INDIA:NIFTY50',
  'INDIA:SENSEX',
  'INDIA:INDIAVIX',
  'USA:SPX',
  'USA:NDX',
  'FX:EURUSD',
  'FX:USDINR',
  'CMD:XAUUSD',
  'GLOBAL:GIFTNIFTY',
];

export async function GET() {
  const quotes = await Promise.all(
    BENCHMARK_IDS.map(async (id) => {
      const inst = getGlobalInstrumentById(id)!;
      const res = await fetchGlobalQuoteWithFallback(inst);
      const sched = getMarketSessionSchedule(inst.region);
      return {
        instrument: inst,
        session: sched,
        ok: res.ok,
        statusCode: res.statusCode,
        quote: res.quote ?? null,
        error: res.error ?? null,
      };
    }),
  );

  // Optional authorized financial headlines via Finnhub when key is configured
  let news: Array<{
    id: number;
    headline: string;
    source: string;
    url: string;
    datetime: number;
  }> = [];
  let newsStatus: 'CONNECTED' | 'NOT_CONFIGURED' | 'UNAVAILABLE' = 'NOT_CONFIGURED';
  const finnhubKey = process.env.FINNHUB_API_KEY?.trim();
  if (finnhubKey) {
    try {
      const res = await fetch(
        `https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(finnhubKey)}`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (res.ok) {
        const raw = (await res.json()) as Array<{
          id: number;
          headline: string;
          source: string;
          url: string;
          datetime: number;
        }>;
        news = Array.isArray(raw) ? raw.slice(0, 8) : [];
        newsStatus = 'CONNECTED';
      } else {
        newsStatus = 'UNAVAILABLE';
      }
    } catch {
      newsStatus = 'UNAVAILABLE';
    }
  }

  return NextResponse.json({
    timestampUtc: new Date().toISOString(),
    benchmarks: quotes,
    news,
    newsStatus,
    note: 'Displays actual market provider data only. Unconfigured feeds explicitly report AUTHENTICATION_REQUIRED or DATA_UNAVAILABLE.',
  });
}
