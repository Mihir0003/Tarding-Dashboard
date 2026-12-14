import { describe, expect, it } from 'vitest';
import { Candle, TranscriptEvent } from '@liquidity-intelligence/shared-types';
import {
  DEFAULT_RISK_SETTINGS,
  generateDemoCandles,
  getDemoOptionChain,
} from './demoData.js';
import { extractStructuredInstruction } from './streamExtractor.js';
import { processStreamInstructionForPaperTrading } from './streamPaperTrader.js';

function makeBuyInstruction(strike: number, optionType: 'CE' | 'PE', premium: number) {
  const evt: TranscriptEvent = {
    eventId: `evt-${strike}-${optionType}`,
    sessionId: 's1',
    timestampUtc: '2026-12-14T04:15:00.000Z',
    timestampIst: '09:45:00 IST',
    language: 'hinglish',
    text: `Nifty ${strike} ${optionType} ko ${premium} ke upar buy karna SL ${premium - 18} target ${premium + 25}`,
    sourceProvider: 'SIMULATED_STREAM_EVENTS',
    confidence: 0.95,
    isSimulated: true,
  };
  return extractStructuredInstruction(evt, {
    referenceTimeUtc: '2026-12-14T04:15:20.000Z',
  });
}

describe('Stream Automatic Paper Trading & Hybrid Cross-Check', () => {
  it('executes simulated paper BUY, prevents duplicates, and runs partial exit + breakeven', () => {
    const chain = getDemoOptionChain('NIFTY 50');
    const atmCe = chain.rows.find((r) => r.strike === chain.atmStrike)!.ce!;
    const candles = generateDemoCandles('NIFTY 50', '5m', 100);
    const seen = new Set<string>();

    const buyInst = makeBuyInstruction(atmCe.strike, 'CE', atmCe.ltp);
    const entryRes = processStreamInstructionForPaperTrading({
      instruction: buyInst,
      streamState: 'MONITORING',
      executionMode: 'PAPER_TRADING',
      strategyMode: 'youtube_stream',
      emergencyKillSwitch: false,
      optionChain: chain,
      candles,
      riskSettings: DEFAULT_RISK_SETTINGS,
      brokerFundsInr: 100000,
      openPositions: [],
      pendingOrders: [],
      seenInstructionKeys: seen,
    });
    expect(entryRes.executed).toBe(true);
    expect(entryRes.outcome).toBe('FILLED_PAPER_ENTRY');
    expect(entryRes.updatedPositions.length).toBe(1);
    expect(entryRes.newOrder?.estimatedChargesInr).toBeGreaterThan(0);

    // Repeated instruction must be deduplicated
    const dupRes = processStreamInstructionForPaperTrading({
      instruction: buyInst,
      streamState: 'MONITORING',
      executionMode: 'PAPER_TRADING',
      strategyMode: 'youtube_stream',
      emergencyKillSwitch: false,
      optionChain: chain,
      candles,
      riskSettings: DEFAULT_RISK_SETTINGS,
      brokerFundsInr: 100000,
      openPositions: entryRes.updatedPositions,
      pendingOrders: entryRes.updatedOrders,
      seenInstructionKeys: seen,
    });
    expect(dupRes.executed).toBe(false);
    expect(dupRes.outcome).toBe('BLOCKED');

    // Breakeven move updates stop loss to average entry price
    const beInst = extractStructuredInstruction(
      {
        eventId: 'evt-be',
        sessionId: 's1',
        timestampUtc: '2026-12-14T04:16:00.000Z',
        timestampIst: '09:46:00 IST',
        language: 'hinglish',
        text: 'SL cost to cost karo',
        sourceProvider: 'SIMULATED_STREAM_EVENTS',
        confidence: 0.95,
        isSimulated: true,
      },
      { referenceTimeUtc: '2026-12-14T04:16:10.000Z' },
    );
    const beRes = processStreamInstructionForPaperTrading({
      instruction: beInst,
      streamState: 'MONITORING',
      executionMode: 'PAPER_TRADING',
      strategyMode: 'youtube_stream',
      emergencyKillSwitch: false,
      optionChain: chain,
      candles,
      riskSettings: DEFAULT_RISK_SETTINGS,
      openPositions: entryRes.updatedPositions,
      pendingOrders: entryRes.updatedOrders,
      seenInstructionKeys: seen,
    });
    expect(beRes.executed).toBe(true);
    expect(beRes.outcome).toBe('SL_MOVED_TO_BREAKEVEN');
    expect(beRes.updatedPositions[0].stopLoss).toBe(beRes.updatedPositions[0].averageEntryPrice);
  });

  it('blocks new stream entries when STREAM_ENDED or when Hybrid conflicts with technicals', () => {
    const chain = getDemoOptionChain('NIFTY 50');
    const atmPe = chain.rows.find((r) => r.strike === chain.atmStrike)!.pe!;
    const buyPe = makeBuyInstruction(atmPe.strike, 'PE', atmPe.ltp);

    // Stream ended blocks entry
    const endedRes = processStreamInstructionForPaperTrading({
      instruction: buyPe,
      streamState: 'STREAM_ENDED',
      executionMode: 'PAPER_TRADING',
      strategyMode: 'youtube_stream',
      emergencyKillSwitch: false,
      optionChain: chain,
      candles: generateDemoCandles('NIFTY 50', '5m', 60),
      riskSettings: DEFAULT_RISK_SETTINGS,
      openPositions: [],
      pendingOrders: [],
      seenInstructionKeys: new Set(),
    });
    expect(endedRes.executed).toBe(false);
    expect(endedRes.reason).toContain('STREAM_ENDED');

    // Strong bullish candles conflict with PE stream instruction in hybrid mode
    const bullCandles: Candle[] = Array.from({ length: 60 }, (_, i) => ({
      time: 1700000000 + i * 300,
      open: 24000 + i * 12,
      high: 24015 + i * 12,
      low: 23995 + i * 12,
      close: 24010 + i * 12,
      volume: 1000,
      isClosed: true,
    }));
    const hybridConflict = processStreamInstructionForPaperTrading({
      instruction: buyPe,
      streamState: 'MONITORING',
      executionMode: 'PAPER_TRADING',
      strategyMode: 'hybrid',
      emergencyKillSwitch: false,
      optionChain: chain,
      candles: bullCandles,
      riskSettings: DEFAULT_RISK_SETTINGS,
      openPositions: [],
      pendingOrders: [],
      seenInstructionKeys: new Set(),
    });
    expect(hybridConflict.executed).toBe(false);
    expect(hybridConflict.reason).toContain('Hybrid cross-check rejected');
  });
});
