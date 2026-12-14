import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  IndexSymbolSchema,
  StrategyModeSchema,
  TimeframeSchema,
} from '@liquidity-intelligence/shared-types';
import {
  generateDemoCandles,
  generateTradingSignal,
  getDemoOptionChain,
  selectBestOptionContract,
} from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { checkPineSourceFiles, getServerState } from '@/lib/server/store';

const AnalyseSchema = z.object({
  index: IndexSymbolSchema.default('NIFTY 50'),
  timeframe: TimeframeSchema.default('5m'),
  strategyMode: StrategyModeSchema.optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'strategy-analyse');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = AnalyseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const mode = parsed.data.strategyMode ?? state.strategyMode;
  const candles = generateDemoCandles(parsed.data.index, parsed.data.timeframe, 140);
  const htfCandles = generateDemoCandles(parsed.data.index, '1h', 80);
  const optionChain = getDemoOptionChain(parsed.data.index);
  const pineFiles = checkPineSourceFiles();
  const activeBroker = state.brokers.find(
    (b) => b.brokerId === state.activeExecutionBroker,
  );
  const latestValidInstruction =
    state.extractedInstructions.find((i) => i.validationStatus === 'VALID') ?? null;

  const signal = generateTradingSignal({
    index: parsed.data.index,
    timeframe: parsed.data.timeframe,
    strategyMode: mode,
    candles,
    htfCandles,
    dataFreshness: 'DEMO',
    optionChain,
    riskSettings: state.riskSettings,
    brokerFundsInr: activeBroker?.availableFundsInr,
    latestStreamInstruction: latestValidInstruction,
    indicatorsConfig: state.indicators,
    combinedSettings: state.strategySettings,
    ...pineFiles,
    indiaVix: 13.65,
  });

  const optionSelection = selectBestOptionContract({
    snapshot: optionChain,
    direction: signal.marketDirection,
    riskSettings: state.riskSettings,
    brokerFundsInr: activeBroker?.availableFundsInr,
  });

  return NextResponse.json({
    signal,
    optionSelection,
    isSimulated: true,
  });
}
