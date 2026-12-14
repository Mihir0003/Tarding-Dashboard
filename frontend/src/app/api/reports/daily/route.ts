import { NextRequest, NextResponse } from 'next/server';
import { getDemoDailyReport } from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'reports-daily');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const base = getDemoDailyReport();
  const totalTrades = state.journal.length;
  const winningTrades = state.journal.filter((j) => j.realizedPnlInr > 0).length;
  const losingTrades = state.journal.filter((j) => j.realizedPnlInr <= 0).length;
  const netPnlInr = Number(
    state.journal.reduce((s, j) => s + j.realizedPnlInr, 0).toFixed(2),
  );
  const totalChargesInr = Number(
    state.journal.reduce((s, j) => s + j.chargesInr, 0).toFixed(2),
  );

  return NextResponse.json({
    ...base,
    totalTrades,
    winningTrades,
    losingTrades,
    netPnlInr,
    totalChargesInr,
    grossPnlInr: Number((netPnlInr + totalChargesInr).toFixed(2)),
  });
}
