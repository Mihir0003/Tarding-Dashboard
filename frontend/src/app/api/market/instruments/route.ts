import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbolSchema, InstrumentMetadata } from '@liquidity-intelligence/shared-types';
import { getDemoOptionChain } from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-instruments');
  if ('error' in auth) return auth.error;

  const indexRaw = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const parsedIndex = IndexSymbolSchema.safeParse(indexRaw);
  if (!parsedIndex.success) {
    return NextResponse.json({ error: 'Invalid index.' }, { status: 400 });
  }

  const state = getServerState();
  const provider = state.activeMarketDataProvider;

  if (provider !== 'mock') {
    const liveInstruments = await getBrokerAdapter(provider)
      .getInstruments(parsedIndex.data)
      .catch(() => []);
    if (liveInstruments.length > 0) {
      return NextResponse.json({
        index: parsedIndex.data,
        isSimulated: false,
        instruments: liveInstruments,
      });
    }
    return NextResponse.json(
      {
        index: parsedIndex.data,
        status: 'DATA_UNAVAILABLE',
        isSimulated: false,
        error: `Live instrument master unavailable from provider (${provider}).`,
        instruments: [],
      },
      { status: 503 },
    );
  }

  if (!isDemoModeEnabled()) {
    return NextResponse.json(
      {
        index: parsedIndex.data,
        status: 'DATA_UNAVAILABLE',
        isSimulated: false,
        error: 'Demo Mode is disabled and no live market data provider is selected.',
        instruments: [],
      },
      { status: 503 },
    );
  }

  const chain = getDemoOptionChain(parsedIndex.data);
  const instruments: InstrumentMetadata[] = [];

  for (const row of chain.rows) {
    if (row.ce) {
      instruments.push({
        exchange: row.ce.exchange,
        tradingSymbol: row.ce.tradingSymbol,
        instrumentToken: row.ce.instrumentToken,
        underlying: parsedIndex.data,
        strike: row.ce.strike,
        expiry: row.ce.expiry,
        optionType: 'CE',
        lotSize: row.ce.lotSize,
        tickSize: 0.05,
        verified: row.ce.verified,
        provider: 'Demo Synthetic Master',
      });
    }
    if (row.pe) {
      instruments.push({
        exchange: row.pe.exchange,
        tradingSymbol: row.pe.tradingSymbol,
        instrumentToken: row.pe.instrumentToken,
        underlying: parsedIndex.data,
        strike: row.pe.strike,
        expiry: row.pe.expiry,
        optionType: 'PE',
        lotSize: row.pe.lotSize,
        tickSize: 0.05,
        verified: row.pe.verified,
        provider: 'Demo Synthetic Master',
      });
    }
  }

  return NextResponse.json({
    index: parsedIndex.data,
    isSimulated: true,
    instruments,
  });
}
