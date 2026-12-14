import { NextRequest, NextResponse } from 'next/server';
import { MarketRegionSchema } from '@liquidity-intelligence/shared-types';
import {
  searchGlobalInstruments,
  selectAutoGlobalMarket,
} from '@liquidity-intelligence/strategy-engine';
import { getAllMarketDataProviderHealth } from '@/lib/server/marketData/providerRouter';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get('q') ?? '';
  const regionRaw = req.nextUrl.searchParams.get('region') ?? 'AUTO';
  const regionParsed = MarketRegionSchema.safeParse(regionRaw);
  const region = regionParsed.success ? regionParsed.data : 'AUTO';

  const state = getServerState();
  const { providers, availabilityByRegion } = await getAllMarketDataProviderHealth();
  const autoSelection = selectAutoGlobalMarket({
    priorityOrder: state.marketPriorityOrder,
    providerAvailableByRegion: availabilityByRegion,
  });

  const instruments = searchGlobalInstruments(query, region);

  return NextResponse.json({
    query,
    region,
    instruments,
    autoSelection,
    providers,
    selectedMarketRegion: state.selectedMarketRegion,
    autoMarketSwitching: state.autoMarketSwitching,
    selectedGlobalInstrumentId: state.selectedGlobalInstrumentId,
  });
}
