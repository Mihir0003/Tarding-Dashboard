import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedRequest } from '@/lib/server/http';
import {
  appendAuditLog,
  getServerState,
  persistServerState,
  resetDemoState,
  syncMockBrokerFunds,
} from '@/lib/server/store';

const PaperActionSchema = z.object({
  action: z.enum(['RESET_DEMO', 'PARTIAL_EXIT', 'COMPLETE_EXIT', 'MOVE_SL_BREAKEVEN']),
  positionId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'paper-trading-get');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  return NextResponse.json({
    isSimulated: true,
    positions: state.paperPositions,
    orders: state.paperOrders,
    journal: state.journal.filter((j) => j.executionMode === 'PAPER_TRADING'),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'paper-trading-post');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = PaperActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.action === 'RESET_DEMO') {
    const fresh = resetDemoState();
    await persistServerState();
    return NextResponse.json({
      reset: true,
      positions: fresh.paperPositions,
      orders: fresh.paperOrders,
    });
  }

  const state = getServerState();
  const pos = state.paperPositions.find((p) => p.positionId === parsed.data.positionId);
  if (!pos) {
    return NextResponse.json({ error: 'Paper position not found.' }, { status: 404 });
  }

  if (parsed.data.action === 'MOVE_SL_BREAKEVEN') {
    pos.stopLoss = pos.averageEntryPrice;
    appendAuditLog('PAPER', `Moved SL to breakeven on ${pos.tradingSymbol}`, auth.user.email);
  } else if (parsed.data.action === 'PARTIAL_EXIT') {
    const exitLots = Math.max(1, Math.floor(pos.remainingQuantity / pos.lotSize / 2));
    const exitQty = Math.min(pos.remainingQuantity, exitLots * pos.lotSize);
    const pnl = Number(((pos.currentMarketPrice - pos.averageEntryPrice) * exitQty).toFixed(2));
    pos.remainingQuantity -= exitQty;
    pos.realizedPnlInr = Number((pos.realizedPnlInr + pnl).toFixed(2));
    pos.targetStatus = 'PARTIAL_BOOKED';
    if (pos.remainingQuantity === 0) {
      state.paperPositions = state.paperPositions.filter((p) => p.positionId !== pos.positionId);
    }
    state.journal.unshift({
      journalId: `jrnl-${Date.now()}`,
      tradeDateIst: new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10),
      brokerId: 'mock',
      executionMode: 'PAPER_TRADING',
      strategySource: pos.strategySource,
      index: pos.index,
      contract: pos.tradingSymbol,
      entryTimeUtc: pos.openedAtUtc,
      exitTimeUtc: new Date().toISOString(),
      quantity: exitQty,
      entryPremium: pos.averageEntryPrice,
      exitPremium: pos.currentMarketPrice,
      stopLoss: pos.stopLoss,
      targets: [pos.target1 ?? 0, pos.target2 ?? 0].filter(Boolean),
      realizedPnlInr: Number((pnl - 48).toFixed(2)),
      chargesInr: 48,
      signalEvidence: ['Partial exit action'],
      transcriptExcerpt: null,
      exitReason: 'PARTIAL_EXIT',
      executionStatus: 'FILLED',
      notes: 'Simulated paper partial exit.',
      isSimulated: true,
    });
  } else if (parsed.data.action === 'COMPLETE_EXIT') {
    const exitQty = pos.remainingQuantity;
    const pnl = Number(((pos.currentMarketPrice - pos.averageEntryPrice) * exitQty).toFixed(2));
    state.paperPositions = state.paperPositions.filter((p) => p.positionId !== pos.positionId);
    state.journal.unshift({
      journalId: `jrnl-${Date.now()}`,
      tradeDateIst: new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10),
      brokerId: 'mock',
      executionMode: 'PAPER_TRADING',
      strategySource: pos.strategySource,
      index: pos.index,
      contract: pos.tradingSymbol,
      entryTimeUtc: pos.openedAtUtc,
      exitTimeUtc: new Date().toISOString(),
      quantity: exitQty,
      entryPremium: pos.averageEntryPrice,
      exitPremium: pos.currentMarketPrice,
      stopLoss: pos.stopLoss,
      targets: [pos.target1 ?? 0, pos.target2 ?? 0].filter(Boolean),
      realizedPnlInr: Number((pnl - 55).toFixed(2)),
      chargesInr: 55,
      signalEvidence: ['Complete exit action'],
      transcriptExcerpt: null,
      exitReason: 'COMPLETE_EXIT',
      executionStatus: 'FILLED',
      notes: 'Simulated paper complete exit.',
      isSimulated: true,
    });
  }

  syncMockBrokerFunds();
  await persistServerState();
  return NextResponse.json({
    positions: state.paperPositions,
    journal: state.journal,
  });
}
