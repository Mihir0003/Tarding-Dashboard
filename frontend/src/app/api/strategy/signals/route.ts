import { NextRequest, NextResponse } from 'next/server';
import {
  IndexSymbolSchema,
  StrategyModeSchema,
  TimeframeSchema,
} from '@liquidity-intelligence/shared-types';
import {
  generateDemoCandles,
  generateTradingSignal,
  getDemoOptionChain,
} from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { checkPineSourceFiles, getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'strategy-signals');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const indexRaw = req.nextUrl.searchParams.get('index');
  const tfRaw = req.nextUrl.searchParams.get('timeframe') ?? '5m';
  const modeRaw = req.nextUrl.searchParams.get('strategyMode') ?? state.strategyMode;

  const tf = TimeframeSchema.safeParse(tfRaw);
  const mode = StrategyModeSchema.safeParse(modeRaw);
  if (!tf.success || !mode.success) {
    return NextResponse.json({ error: 'Invalid timeframe or strategyMode.' }, { status: 400 });
  }

  const indices =
    indexRaw && indexRaw !== 'BOTH'
      ? [IndexSymbolSchema.parse(indexRaw)]
      : (['NIFTY 50', 'SENSEX'] as const);

  const provider = state.activeMarketDataProvider;
  const allowDemo = isDemoModeEnabled() && provider === 'mock';
  const pineFiles = checkPineSourceFiles();
  const activeBroker = state.brokers.find(
    (b) => b.brokerId === state.activeExecutionBroker,
  );
  const latestValidInstruction =
    state.extractedInstructions.find((i) => i.validationStatus === 'VALID') ?? null;

  const signals = await Promise.all(
    indices.map(async (idx) => {
      const candles = allowDemo
        ? generateDemoCandles(idx, tf.data, 140)
        : await getBrokerAdapter(provider)
            .getCandles(idx, tf.data, 140)
            .catch(() => []);
      const htfCandles = allowDemo
        ? generateDemoCandles(idx, state.strategySettings.higherTimeframe, 80)
        : await getBrokerAdapter(provider)
            .getCandles(idx, state.strategySettings.higherTimeframe, 80)
            .catch(() => []);
      const optionChain = allowDemo
        ? getDemoOptionChain(idx)
        : await getBrokerAdapter(provider)
            .getOptionChain(idx)
            .catch(() => null);
      const dataFreshness = allowDemo
        ? 'DEMO'
        : candles.length >= 30 && optionChain
          ? 'LIVE'
          : 'STALE';

      return generateTradingSignal({
        index: idx,
        timeframe: tf.data,
        strategyMode: mode.data,
        candles,
        htfCandles,
        dataFreshness,
        optionChain,
        riskSettings: state.riskSettings,
        brokerFundsInr: activeBroker?.availableFundsInr,
        latestStreamInstruction: latestValidInstruction,
        indicatorsConfig: state.indicators,
        combinedSettings: state.strategySettings,
        ...pineFiles,
        indiaVix: allowDemo ? 13.65 : null,
      });
    }),
  );

  return NextResponse.json({ signals, isSimulated: allowDemo });
}
