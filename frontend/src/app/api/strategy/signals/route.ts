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

  const indices = indexRaw && indexRaw !== 'BOTH'
    ? [IndexSymbolSchema.parse(indexRaw)]
    : (['NIFTY 50', 'SENSEX'] as const);

  const pineFiles = checkPineSourceFiles();
  const activeBroker = state.brokers.find(
    (b) => b.brokerId === state.activeExecutionBroker,
  );
  const latestValidInstruction =
    state.extractedInstructions.find((i) => i.validationStatus === 'VALID') ?? null;

  const signals = indices.map((idx) =>
    generateTradingSignal({
      index: idx,
      timeframe: tf.data,
      strategyMode: mode.data,
      candles: generateDemoCandles(idx, tf.data, 140),
      htfCandles: generateDemoCandles(idx, state.strategySettings.higherTimeframe, 80),
      dataFreshness: 'DEMO',
      optionChain: getDemoOptionChain(idx),
      riskSettings: state.riskSettings,
      brokerFundsInr: activeBroker?.availableFundsInr,
      latestStreamInstruction: latestValidInstruction,
      indicatorsConfig: state.indicators,
      combinedSettings: state.strategySettings,
      ...pineFiles,
      indiaVix: 13.65,
    }),
  );

  return NextResponse.json({ signals, isSimulated: true });
}
