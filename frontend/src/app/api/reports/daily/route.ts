import { NextRequest, NextResponse } from 'next/server';
import {
  DailyReport,
  ExecutionMode,
  StrategyMode,
} from '@liquidity-intelligence/shared-types';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'reports-daily');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const todayIst = new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);
  const totalTrades = state.journal.length;
  const winningTrades = state.journal.filter((j) => j.realizedPnlInr > 0).length;
  const losingTrades = state.journal.filter((j) => j.realizedPnlInr <= 0).length;
  const netPnlInr = Number(
    state.journal.reduce((s, j) => s + j.realizedPnlInr, 0).toFixed(2),
  );
  const totalChargesInr = Number(
    state.journal.reduce((s, j) => s + j.chargesInr, 0).toFixed(2),
  );

  const buckets = new Map<
    string,
    { strategySource: StrategyMode; executionMode: ExecutionMode; trades: number; netPnlInr: number }
  >();
  for (const j of state.journal) {
    const key = `${j.strategySource}:${j.executionMode}`;
    const existing = buckets.get(key) ?? {
      strategySource: j.strategySource,
      executionMode: j.executionMode,
      trades: 0,
      netPnlInr: 0,
    };
    existing.trades += 1;
    existing.netPnlInr = Number((existing.netPnlInr + j.realizedPnlInr).toFixed(2));
    buckets.set(key, existing);
  }

  const report: DailyReport = {
    reportDateIst: todayIst,
    generatedAtUtc: new Date().toISOString(),
    isSimulated: state.journal.every((j) => j.isSimulated),
    totalTrades,
    winningTrades,
    losingTrades,
    grossPnlInr: Number((netPnlInr + totalChargesInr).toFixed(2)),
    totalChargesInr,
    netPnlInr,
    breakdownByStrategy: Array.from(buckets.values()),
    observations: [
      state.journal.some((j) => !j.isSimulated)
        ? 'Contains live broker trade records.'
        : 'All values above are simulated Demo/Paper trading records.',
      'Paper and real-money ledgers remain strictly separated.',
    ],
  };

  return NextResponse.json(report);
}
