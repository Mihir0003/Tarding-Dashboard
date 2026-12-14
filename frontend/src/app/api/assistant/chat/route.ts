import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  generateDemoCandles,
  generateTradingSignal,
  getDemoDailyReport,
  getDemoOptionChain,
  getDemoQuote,
  selectBestOptionContract,
} from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { checkPineSourceFiles, getServerState } from '@/lib/server/store';

const ChatSchema = z.object({
  message: z.string().min(1).max(1500),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'assistant-chat');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = ChatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const msg = parsed.data.message.toLowerCase();
  const state = getServerState();
  const pineFiles = checkPineSourceFiles();
  const latestInst = state.extractedInstructions[0] ?? null;

  const runAnalysis = (idx: 'NIFTY 50' | 'SENSEX') => {
    const quote = getDemoQuote(idx);
    const candles = generateDemoCandles(idx, '5m', 140);
    const htfCandles = generateDemoCandles(idx, '1h', 80);
    const chain = getDemoOptionChain(idx);
    const sig = generateTradingSignal({
      index: idx,
      timeframe: '5m',
      strategyMode: state.strategyMode,
      candles,
      htfCandles,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: state.riskSettings,
      latestStreamInstruction: latestInst,
      ...pineFiles,
      indiaVix: 13.65,
    });
    const opt = selectBestOptionContract({
      snapshot: chain,
      direction: sig.marketDirection,
      riskSettings: state.riskSettings,
    });
    return { quote, sig, opt };
  };

  const toolCallsUsed: string[] = [];
  let reply = '';
  let structuredData: Record<string, unknown> = {};

  if (msg.includes('both') || msg.includes('scan')) {
    toolCallsUsed.push('strategy.analyse(NIFTY 50)', 'strategy.analyse(SENSEX)');
    const n = runAnalysis('NIFTY 50');
    const s = runAnalysis('SENSEX');
    reply = [
      `Dual-Index Deterministic Scan (${state.strategyMode}, Demo Feed):`,
      `• NIFTY 50: ${n.quote.ltp} (${n.quote.changePct >= 0 ? '+' : ''}${n.quote.changePct}%) | Direction: ${n.sig.marketDirection} | HTF Bias: ${n.sig.higherTimeframeBias} | Signal: ${n.sig.state} | Rule Confluence: ${n.sig.confluenceScore.score}/100`,
      `• SENSEX: ${s.quote.ltp} (${s.quote.changePct >= 0 ? '+' : ''}${s.quote.changePct}%) | Direction: ${s.sig.marketDirection} | HTF Bias: ${s.sig.higherTimeframeBias} | Signal: ${s.sig.state} | Rule Confluence: ${s.sig.confluenceScore.score}/100`,
      `Note: Confluence score is rule-based, not a probability of profit. Original Pine Script modules await user source files.`,
    ].join('\n');
    structuredData = { nifty: n.sig, sensex: s.sig };
  } else if (msg.includes('sensex')) {
    toolCallsUsed.push('market.quote(SENSEX)', 'strategy.analyse(SENSEX)', 'optionChain.select(SENSEX)');
    const s = runAnalysis('SENSEX');
    reply = [
      `SENSEX Analysis (5m, Demo Feed):`,
      `• Spot: ${s.quote.ltp} | Direction: ${s.sig.marketDirection} | HTF Bias: ${s.sig.higherTimeframeBias} | Signal: ${s.sig.state}`,
      `• Entry Condition: ${s.sig.entryCondition}`,
      `• Stop Loss: ${s.sig.stopLoss ?? 'N/A'} | T1: ${s.sig.target1 ?? 'N/A'} | T2: ${s.sig.target2 ?? 'N/A'}`,
      s.opt.selected
        ? `• Option Candidate: ${s.opt.selected.tradingSymbol} @ ₹${s.opt.selected.ltp} | Sizing: ${s.opt.sizing?.permissibleLots ?? 0} lot(s), Est. Risk ₹${s.opt.sizing?.potentialLossAtStopInr ?? 0}`
        : `• Option Selection: NO_TRADE (${s.opt.reasons.join('; ')})`,
    ].join('\n');
    structuredData = { signal: s.sig, option: s.opt };
  } else if (msg.includes('youtube') || msg.includes('stream') || msg.includes('transcript')) {
    toolCallsUsed.push('stream.events()', 'stream.compareWithTechnical()');
    reply = latestInst
      ? `Latest Stream Extraction (${latestInst.timestampIst}): "${latestInst.evidenceExcerpt}" -> Action: ${latestInst.action}, Validation: ${latestInst.validationStatus}${latestInst.rejectionReasons.length ? ` (${latestInst.rejectionReasons.join('; ')})` : ''}.`
      : 'No stream instructions extracted yet.';
    structuredData = { latestInstruction: latestInst };
  } else if (msg.includes('position') || msg.includes('open')) {
    toolCallsUsed.push('brokers.positions()');
    const pos = state.paperPositions;
    reply =
      pos.length > 0
        ? pos
            .map(
              (p) =>
                `• ${p.tradingSymbol} (${p.executionMode}): Qty ${p.remainingQuantity} @ Avg ₹${p.averageEntryPrice} | CMP ₹${p.currentMarketPrice} | Unrealized P&L ₹${p.unrealizedPnlInr} | SL ₹${p.stopLoss ?? 'None'}`,
            )
            .join('\n')
        : 'No open positions currently.';
    structuredData = { positions: pos };
  } else if (msg.includes('order') || msg.includes('pending') || msg.includes('preview')) {
    toolCallsUsed.push('orders.status()');
    reply = `Orders in ledger: ${state.paperOrders.length} paper order(s), ${state.liveOrders.length} live order(s). To prepare a new order proposal, use the Trading Terminal or Order Book preview workflow with explicit confirmation (AI cannot authorize real-money orders).`;
    structuredData = { paperOrders: state.paperOrders.slice(0, 5) };
  } else if (msg.includes('performance') || msg.includes('today') || msg.includes('report')) {
    toolCallsUsed.push('reports.daily()');
    const r = getDemoDailyReport();
    reply = `Daily Report (${r.reportDateIst}, ${r.isSimulated ? 'Simulated' : 'Live'}): Trades ${r.totalTrades}, Win ${r.winningTrades}, Loss ${r.losingTrades}, Net P&L ₹${r.netPnlInr} (after ₹${r.totalChargesInr} charges).`;
    structuredData = { report: r };
  } else {
    toolCallsUsed.push('market.quote(NIFTY 50)', 'strategy.analyse(NIFTY 50)', 'optionChain.select(NIFTY 50)');
    const n = runAnalysis('NIFTY 50');
    reply = [
      `NIFTY 50 Analysis (5m, Demo Feed):`,
      `• Spot: ${n.quote.ltp} | Direction: ${n.sig.marketDirection} | HTF Bias: ${n.sig.higherTimeframeBias} | Signal: ${n.sig.state} | Rule Confluence: ${n.sig.confluenceScore.score}/100`,
      `• Supporting: ${n.sig.supportingEvidence.join(' | ') || 'None'}`,
      `• Conflicting/Guards: ${n.sig.conflictingEvidence.join(' | ') || 'None'}`,
      n.opt.selected
        ? `• Option Candidate: ${n.opt.selected.tradingSymbol} @ ₹${n.opt.selected.ltp} (${n.opt.sizing?.permissibleLots ?? 0} lot, Risk ₹${n.opt.sizing?.potentialLossAtStopInr ?? 0})`
        : `• Option Selection: NO_TRADE`,
    ].join('\n');
    structuredData = { signal: n.sig, option: n.opt };
  }

  return NextResponse.json({
    reply,
    toolCallsUsed,
    structuredData,
    disclaimer:
      'Responses are strictly grounded in deterministic backend tools. AI never fabricates prices, win probabilities, or authorizes real-money orders.',
  });
}
