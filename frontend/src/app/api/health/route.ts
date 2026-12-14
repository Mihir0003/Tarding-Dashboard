import { NextResponse } from 'next/server';
import {
  getPineStrategyRequirements,
  selectAutoGlobalMarket,
} from '@liquidity-intelligence/strategy-engine';
import {
  isAuthSecretConfigured,
  isDemoModeEnabled,
  isLiveTradingKillSwitchActive,
} from '@/lib/server/auth';
import { getAllMarketDataProviderHealth } from '@/lib/server/marketData/providerRouter';
import { getIndianMarketSessionInfo } from '@/lib/server/marketSession';
import { checkPineSourceFiles, getServerState } from '@/lib/server/store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  const state = getServerState();
  const pineFiles = checkPineSourceFiles();
  const pineStatus = getPineStrategyRequirements(pineFiles);
  const sessionInfo = getIndianMarketSessionInfo();
  const { providers, availabilityByRegion } = await getAllMarketDataProviderHealth();
  const globalAuto = selectAutoGlobalMarket({
    priorityOrder: state.marketPriorityOrder,
    providerAvailableByRegion: availabilityByRegion,
  });

  let backendStatus: 'REACHABLE' | 'UNCONFIGURED_OR_OFFLINE' = 'UNCONFIGURED_OR_OFFLINE';
  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (backendUrl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(`${backendUrl.replace(/\/$/, '')}/api/health`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timeout);
      if (res.ok) backendStatus = 'REACHABLE';
    } catch {
      backendStatus = 'UNCONFIGURED_OR_OFFLINE';
    }
  }

  return NextResponse.json({
    status: 'OK',
    timestampUtc: new Date().toISOString(),
    demoMode: isDemoModeEnabled(),
    authSecretConfigured: isAuthSecretConfigured(),
    liveTradingEnabled: !isLiveTradingKillSwitchActive(),
    emergencyKillSwitch: state.emergencyKillSwitch,
    activeExecutionBroker: state.activeExecutionBroker,
    activeMarketDataProvider: state.activeMarketDataProvider,
    executionMode: state.executionMode,
    streamState: state.streamState,
    marketSession: sessionInfo,
    globalAutoSelection: globalAuto,
    marketDataProviders: providers,
    backendService: backendStatus,
    pineStrategies: pineStatus,
    supabaseConfigured: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
    aiConfigured: Boolean(process.env.AI_PROVIDER_API_KEY),
    youtubeApiConfigured: Boolean(process.env.YOUTUBE_API_KEY),
  });
}
