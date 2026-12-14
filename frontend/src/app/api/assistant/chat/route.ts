import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  analyseGlobalInstrument,
  generateDemoCandles,
  generateTradingSignal,
  getDemoDailyReport,
  getDemoOptionChain,
  getDemoQuote,
  getGlobalInstrumentById,
  getMarketSessionSchedule,
  searchGlobalInstruments,
  selectBestOptionContract,
} from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import {
  fetchGlobalCandlesWithFallback,
  fetchGlobalQuoteWithFallback,
} from '@/lib/server/marketData/providerRouter';
import { checkPineSourceFiles, getServerState } from '@/lib/server/store';

const ChatSchema = z.object({
  message: z.string().min(1).max(1500),
  language: z.enum(['en', 'hi', 'hinglish']).optional(),
});

async function runDeterministicTools(index: 'NIFTY 50' | 'SENSEX') {
  const state = getServerState();
  const provider = state.activeMarketDataProvider;
  const allowDemo = isDemoModeEnabled() && provider === 'mock';
  const pineFiles = checkPineSourceFiles();
  const latestInst = state.extractedInstructions[0] ?? null;

  const quote = allowDemo
    ? getDemoQuote(index)
    : await getBrokerAdapter(provider).getQuote(index).catch(() => null);
  const candles = allowDemo
    ? generateDemoCandles(index, '5m', 140)
    : await getBrokerAdapter(provider).getCandles(index, '5m', 140).catch(() => []);
  const htfCandles = allowDemo
    ? generateDemoCandles(index, state.strategySettings.higherTimeframe, 80)
    : await getBrokerAdapter(provider)
        .getCandles(index, state.strategySettings.higherTimeframe, 80)
        .catch(() => []);
  const chain = allowDemo
    ? getDemoOptionChain(index)
    : await getBrokerAdapter(provider).getOptionChain(index).catch(() => null);

  const freshness = allowDemo
    ? 'DEMO'
    : candles.length >= 30 && chain
      ? 'LIVE'
      : 'STALE';

  const sig = generateTradingSignal({
    index,
    timeframe: '5m',
    strategyMode: state.strategyMode,
    candles,
    htfCandles,
    dataFreshness: freshness,
    optionChain: chain,
    riskSettings: state.riskSettings,
    latestStreamInstruction: latestInst,
    indicatorsConfig: state.indicators,
    combinedSettings: state.strategySettings,
    ...pineFiles,
    indiaVix: allowDemo ? 13.65 : null,
  });

  const opt = selectBestOptionContract({
    snapshot: chain,
    direction: sig.marketDirection,
    riskSettings: state.riskSettings,
  });

  return { quote, sig, opt, allowDemo };
}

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
  const latestInst = state.extractedInstructions[0] ?? null;
  const toolCallsUsed: string[] = [];
  let deterministicReply = '';
  let structuredData: Record<string, unknown> = {};

  const isHindiOrHinglish =
    parsed.data.language === 'hi' ||
    parsed.data.language === 'hinglish' ||
    /[\u0900-\u097F]/.test(parsed.data.message) ||
    /\b(kya|hai|kaun|kitna|batao|abhi|nifty|chal|raha|kyun)\b/i.test(msg);

  const globalQueryHit = ['btc', 'eth', 'sol', 'nasdaq', 'ndx', 'spx', 's&p', 'xau', 'gold', 'eurusd', 'usdinr', 'aapl', 'nvda', 'tsla']
    .find((kw) => msg.includes(kw));

  if (msg.includes('markets') && (msg.includes('open') || msg.includes('opening') || msg.includes('session'))) {
    toolCallsUsed.push('global.sessions()');
    const regions = ['INDIA', 'USA', 'FOREX', 'COMMODITIES', 'CRYPTO', 'GLOBAL_INDICES'] as const;
    const scheds = regions.map((r) => getMarketSessionSchedule(r));
    deterministicReply = [
      'Global Exchange Session Status (Real-Time DST & Calendar):',
      ...scheds.map(
        (s) =>
          `• ${s.region} (${s.exchange}): ${s.phase} — Local: ${s.localTimeFormatted} | ${s.nextChangeLabel}`,
      ),
    ].join('\n');
    structuredData = { sessions: scheds };
  } else if (msg.includes('watchlist')) {
    toolCallsUsed.push('global.watchlistQuotes()');
    const items = await Promise.all(
      state.watchlist.slice(0, 6).map(async (w) => {
        const inst = getGlobalInstrumentById(w.instrumentId);
        if (!inst) return null;
        const q = await fetchGlobalQuoteWithFallback(inst);
        return { inst, q };
      }),
    );
    deterministicReply = [
      'Global Watchlist Snapshot (Actual Providers Only):',
      ...items
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .map(({ inst, q }) =>
          q.ok && q.quote
            ? `• ${inst.symbol} (${inst.exchange}): ${q.quote.ltp} ${inst.currency} (${q.quote.changePct}%) [${q.quote.provider}]`
            : `• ${inst.symbol} (${inst.exchange}): ${q.statusCode} (${q.error ?? 'Provider key required'})`,
        ),
    ].join('\n');
    structuredData = { watchlist: items.filter(Boolean) };
  } else if (globalQueryHit && !msg.includes('nifty') && !msg.includes('sensex')) {
    const keywordMap: Record<string, string> = {
      btc: 'CRYPTO:BTCUSD',
      eth: 'CRYPTO:ETHUSD',
      sol: 'CRYPTO:SOLUSD',
      nasdaq: 'USA:NDX',
      ndx: 'USA:NDX',
      spx: 'USA:SPX',
      's&p': 'USA:SPX',
      xau: 'CMD:XAUUSD',
      gold: 'CMD:XAUUSD',
      eurusd: 'FX:EURUSD',
      usdinr: 'FX:USDINR',
      aapl: 'USA:AAPL',
      nvda: 'USA:NVDA',
      tsla: 'USA:TSLA',
    };
    const instId = keywordMap[globalQueryHit] ?? searchGlobalInstruments(globalQueryHit)[0]?.id ?? 'CRYPTO:BTCUSD';
    const inst = getGlobalInstrumentById(instId)!;
    toolCallsUsed.push(`global.quote(${inst.symbol})`, `global.candles(${inst.symbol})`, `global.analyse(${inst.symbol})`);
    const [qRes, ltfRes, htfRes] = await Promise.all([
      fetchGlobalQuoteWithFallback(inst),
      fetchGlobalCandlesWithFallback(inst, '15m', 140),
      fetchGlobalCandlesWithFallback(inst, '1h', 80),
    ]);
    const sched = getMarketSessionSchedule(inst.region);
    const analysis = analyseGlobalInstrument({
      instrument: inst,
      timeframe: '15m',
      higherTimeframe: '1h',
      candles: ltfRes.candles,
      htfCandles: htfRes.candles,
      providerName: ltfRes.provider,
      freshness: ltfRes.ok ? ltfRes.freshness : ltfRes.freshness,
      marketSession: sched.phase,
    });
    deterministicReply = [
      `${inst.symbol} (${inst.exchange}, ${inst.currency}) Global Analysis:`,
      `• Spot: ${qRes.ok && qRes.quote ? `${qRes.quote.ltp} ${inst.currency} (${qRes.quote.provider})` : `${qRes.statusCode} — ${qRes.error}`}`,
      `• Direction: ${analysis.direction} | Setup: ${analysis.state} (${analysis.setupLifecycle}) | Session: ${sched.phase}`,
      `• Entry Condition: ${analysis.entryCondition}`,
      `• Conflicting / Guards: ${analysis.conflictingIndicators.join(' | ') || 'None'}`,
    ].join('\n');
    structuredData = { instrument: inst, quote: qRes.quote ?? null, analysis };
  } else if (
    msg.includes('both') ||
    msg.includes('scan') ||
    (msg.includes('nifty') && msg.includes('sensex')) ||
    msg.includes('which index') ||
    msg.includes('confirmed setup') ||
    msg.includes('kaun')
  ) {
    toolCallsUsed.push('strategy.analyse(NIFTY 50)', 'strategy.analyse(SENSEX)');
    const [n, s] = await Promise.all([
      runDeterministicTools('NIFTY 50'),
      runDeterministicTools('SENSEX'),
    ]);
    const confirmedList = [n.sig, s.sig].filter((x) => x.confirmationStatus === 'CONFIRMED');
    deterministicReply = [
      `Dual-Index Deterministic Scan (${state.strategyMode}, ${n.allowDemo ? 'Demo Feed' : 'Live Feed'}):`,
      `• NIFTY 50: ${n.quote?.ltp ?? 'DATA_UNAVAILABLE'} | Direction: ${n.sig.marketDirection} (${n.sig.sentimentLabel}) | HTF (${n.sig.higherTimeframe}): ${n.sig.higherTimeframeBias} | Signal: ${n.sig.state} | Confluence: ${n.sig.confluenceScore.score}/100`,
      `• SENSEX: ${s.quote?.ltp ?? 'DATA_UNAVAILABLE'} | Direction: ${s.sig.marketDirection} (${s.sig.sentimentLabel}) | HTF (${s.sig.higherTimeframe}): ${s.sig.higherTimeframeBias} | Signal: ${s.sig.state} | Confluence: ${s.sig.confluenceScore.score}/100`,
      `• Confirmed Setups: ${confirmedList.length > 0 ? confirmedList.map((c) => `${c.index} (${c.state})`).join(', ') : 'None confirmed currently (WAIT / NO_TRADE)'}`,
    ].join('\n');
    structuredData = { nifty: n.sig, sensex: s.sig };
  } else if (msg.includes('youtube') || msg.includes('stream') || msg.includes('trader') || msg.includes('transcript')) {
    toolCallsUsed.push('stream.events()', 'stream.latestInstruction()');
    deterministicReply = latestInst
      ? `Latest Stream Instruction (${latestInst.timestampIst}, ${latestInst.validationStatus}): "${latestInst.evidenceExcerpt}" -> Action: ${latestInst.action}, Index: ${latestInst.index ?? 'Unspecified'}, Strike: ${latestInst.strike ?? 'Unspecified'} ${latestInst.optionType ?? ''}${latestInst.rejectionReasons.length ? ` | Notes: ${latestInst.rejectionReasons.join('; ')}` : ''}.`
      : 'No stream instructions extracted yet.';
    structuredData = { latestInstruction: latestInst };
  } else if (msg.includes('rejected') || msg.includes('reject') || msg.includes('kyun')) {
    toolCallsUsed.push('strategy.rejectionReasons()', 'orders.rejected()');
    const n = await runDeterministicTools('NIFTY 50');
    const rejectedOrders = [...state.paperOrders, ...state.liveOrders].filter(
      (o) => o.status === 'REJECTED' || o.rejectionReason,
    );
    deterministicReply = [
      `Rejection & Guard Reasons:`,
      `• Strategy Conflicting/Blocking Evidence: ${n.sig.conflictingEvidence.join(' | ') || 'None'}`,
      rejectedOrders.length > 0
        ? `• Rejected Orders: ${rejectedOrders.slice(0, 3).map((o) => `${o.orderId} (${o.rejectionReason})`).join('; ')}`
        : `• Rejected Orders: None in current session.`,
      latestInst && latestInst.validationStatus !== 'VALID'
        ? `• Latest Stream Rejection (${latestInst.validationStatus}): ${latestInst.rejectionReasons.join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    structuredData = { signal: n.sig, rejectedOrders: rejectedOrders.slice(0, 5) };
  } else if (msg.includes('position') || msg.includes('open')) {
    toolCallsUsed.push('brokers.positions()');
    const pos = state.paperPositions;
    deterministicReply =
      pos.length > 0
        ? pos
            .map(
              (p) =>
                `• ${p.tradingSymbol} (${p.executionMode}): Qty ${p.remainingQuantity} @ Avg ₹${p.averageEntryPrice} | CMP ₹${p.currentMarketPrice} | Unrealized ₹${p.unrealizedPnlInr} | SL ₹${p.stopLoss ?? 'None'}`,
            )
            .join('\n')
        : 'No open positions currently.';
    structuredData = { positions: pos };
  } else if (msg.includes('report') || msg.includes('performance') || msg.includes('today')) {
    toolCallsUsed.push('reports.daily()');
    const r = getDemoDailyReport();
    deterministicReply = `Daily Report (${r.reportDateIst}, ${r.isSimulated ? 'Simulated' : 'Live'}): Trades ${r.totalTrades}, Net P&L ₹${r.netPnlInr} (Charges ₹${r.totalChargesInr}).`;
    structuredData = { report: r };
  } else {
    const targetIdx: 'NIFTY 50' | 'SENSEX' = msg.includes('sensex') ? 'SENSEX' : 'NIFTY 50';
    toolCallsUsed.push(
      `market.quote(${targetIdx})`,
      `strategy.analyse(${targetIdx})`,
      `optionChain.select(${targetIdx})`,
      `capital.calculate(${targetIdx})`,
    );
    const res = await runDeterministicTools(targetIdx);
    const cand = res.sig.optionCandidate;
    deterministicReply = [
      `${targetIdx} Deterministic Analysis (${res.sig.signalTimeframe}, HTF ${res.sig.higherTimeframe}, ${res.allowDemo ? 'Demo Feed' : 'Live Feed'}):`,
      `• Spot: ${res.quote?.ltp ?? 'DATA_UNAVAILABLE'} | Direction: ${res.sig.marketDirection} (${res.sig.sentimentLabel}) | HTF Bias: ${res.sig.higherTimeframeBias} | Signal: ${res.sig.state}`,
      `• Entry Condition: ${res.sig.entryCondition}`,
      `• Index Levels: SL ${res.sig.stopLoss ?? 'N/A'} | T1 ${res.sig.target1 ?? 'N/A'} | T2 ${res.sig.target2 ?? 'N/A'} | T3 ${res.sig.target3 ?? 'N/A'}`,
      cand
        ? `• Option Candidate: ${cand.tradingSymbol} @ ₹${cand.ltp} (${cand.optionType}) | Lots: ${cand.permissibleLots} (${cand.quantity} qty) | Capital Required: ₹${cand.requiredPremiumInr} | Est. Charges: ₹${cand.estimatedChargesInr} | Potential Loss @ SL: ₹${cand.potentialLossAtStopInr} | Conditional Profit @ T1: ₹${cand.conditionalTargetProfitInr} (R:R ${cand.riskRewardRatio})`
        : `• Option Candidate: NO_TRADE (${res.sig.blockedReason ?? res.opt.reasons.join('; ')})`,
      `• Supporting: ${res.sig.supportingEvidence.join(' | ') || 'None'}`,
      `• Conflicting: ${res.sig.conflictingEvidence.join(' | ') || 'None'}`,
    ].join('\n');
    structuredData = { signal: res.sig, option: res.opt };
  }

  // Optional OpenAI-compatible natural language synthesis strictly grounded in tool outputs
  let finalReply = deterministicReply;
  let aiProviderUsed = false;
  const aiKey = process.env.AI_PROVIDER_API_KEY?.trim();
  const aiBase = (process.env.AI_PROVIDER_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const aiModel = process.env.AI_MODEL_CHAT || 'gpt-4o-mini';

  if (aiKey) {
    try {
      const llmRes = await fetch(`${aiBase}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aiKey}`,
        },
        body: JSON.stringify({
          model: aiModel,
          temperature: 0.1,
          messages: [
            {
              role: 'system',
              content:
                'You are Liquidity Intelligence Assistant. Answer ONLY using the verified deterministic tool outputs provided below. Never invent prices, strikes, win probabilities, or broker fills, and never authorize live orders. Reply in the same language (English, Hindi, or Hinglish) as the user.',
            },
            {
              role: 'user',
              content: `User Question (${isHindiOrHinglish ? 'Hindi/Hinglish context' : 'English'}): ${parsed.data.message}\n\nVerified Backend Tool Summary:\n${deterministicReply}`,
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (llmRes.ok) {
        const json = (await llmRes.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = json.choices?.[0]?.message?.content?.trim();
        if (content) {
          finalReply = content;
          aiProviderUsed = true;
        }
      }
    } catch {
      // Safe deterministic fallback if AI provider times out
    }
  }

  return NextResponse.json({
    reply: finalReply,
    deterministicSummary: deterministicReply,
    aiProviderUsed,
    toolCallsUsed,
    structuredData,
    disclaimer:
      'Strictly grounded in deterministic backend tools. AI never invents live market data or authorizes real-money orders.',
  });
}
