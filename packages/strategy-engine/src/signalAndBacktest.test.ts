import { describe, expect, it } from 'vitest';
import { Candle } from '@liquidity-intelligence/shared-types';
import { generateDemoCandles, getDemoOptionChain, DEFAULT_RISK_SETTINGS } from './demoData.js';
import { generateTradingSignal } from './signalEngine.js';
import { runBacktest } from './backtester.js';
import { extractStructuredInstruction } from './streamExtractor.js';

describe('Signal Engine & Backtester Guards', () => {
  it('withholds Liquidity Hunter and HTF Sweep CISD execution when Pine sources are missing', () => {
    const candles = generateDemoCandles('NIFTY 50', '5m', 60);
    const chain = getDemoOptionChain('NIFTY 50');

    const lhSignal = generateTradingSignal({
      index: 'NIFTY 50',
      timeframe: '5m',
      strategyMode: 'technical_liquidity_hunter',
      candles,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
    });
    expect(lhSignal.state).toBe('NO_TRADE');
    expect(lhSignal.pineSourceStatus).toBe('PENDING_PINE_SOURCE');
    expect(lhSignal.confirmationStatus).toBe('UNAVAILABLE');

    const bt = runBacktest({
      request: {
        index: 'NIFTY 50',
        timeframe: '5m',
        strategyMode: 'technical_htf_cisd',
        initialCapitalInr: 100000,
        riskPerTradeInr: 2000,
        slippageBps: 10,
        brokeragePerOrderInr: 20,
        isOptionContractBacktest: false,
      },
      candles,
    });
    expect(bt.status).toBe('BLOCKED_MISSING_PINE_SOURCE');
    expect(bt.trades.length).toBe(0);
  });

  it('blocks signal generation on STALE market data and ignores unclosed tail candles', () => {
    const candles = generateDemoCandles('SENSEX', '5m', 60);
    const chain = getDemoOptionChain('SENSEX');
    const staleSig = generateTradingSignal({
      index: 'SENSEX',
      timeframe: '5m',
      strategyMode: 'hybrid',
      candles,
      dataFreshness: 'STALE',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
    });
    expect(staleSig.state).toBe('NO_TRADE');
    expect(staleSig.confirmationStatus).toBe('INVALIDATED');

    // Unclosed candle with extreme spike must be excluded from confirmed signal calculation
    const closedOnly = candles.slice();
    const withUnclosedSpike: Candle[] = [
      ...closedOnly,
      {
        time: closedOnly[closedOnly.length - 1].time + 300,
        open: 80000,
        high: 95000,
        low: 70000,
        close: 72000,
        volume: null,
        isClosed: false,
      },
    ];
    const sigA = generateTradingSignal({
      index: 'SENSEX',
      timeframe: '5m',
      strategyMode: 'technical_combined',
      candles: closedOnly,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
      nowUtc: '2026-12-14T09:45:00.000Z',
    });
    const sigB = generateTradingSignal({
      index: 'SENSEX',
      timeframe: '5m',
      strategyMode: 'technical_combined',
      candles: withUnclosedSpike,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
      nowUtc: '2026-12-14T09:45:00.000Z',
    });
    expect(sigA.state).toBe(sigB.state);
    expect(sigA.stopLoss).toBe(sigB.stopLoss);
  });

  it('forces UNCERTAIN / WAIT on conflicting LTF vs HTF or conflicting stream vs technical signals', () => {
    const bullLtf: Candle[] = Array.from({ length: 50 }, (_, i) => ({
      time: 1700000000 + i * 300,
      open: 24000 + i * 10,
      high: 24010 + i * 10,
      low: 23995 + i * 10,
      close: 24008 + i * 10,
      volume: 1000,
      isClosed: true,
    }));
    const bearHtf: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      time: 1700000000 + i * 3600,
      open: 25000 - i * 25,
      high: 25010 - i * 25,
      low: 24985 - i * 25,
      close: 24990 - i * 25,
      volume: 10000,
      isClosed: true,
    }));
    const chain = getDemoOptionChain('NIFTY 50');

    const conflictTf = generateTradingSignal({
      index: 'NIFTY 50',
      timeframe: '5m',
      strategyMode: 'technical_combined',
      candles: bullLtf,
      htfCandles: bearHtf,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
    });
    expect(conflictTf.marketDirection).toBe('UNCERTAIN');
    expect(conflictTf.state).toBe('WAIT');
    expect(conflictTf.conflictingEvidence.some((e) => e.includes('Conflicting timeframes'))).toBe(true);

    // Conflicting stream PE instruction when technicals (LTF & HTF) are bullish
    const bullHtf: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      time: 1700000000 + i * 3600,
      open: 24000 + i * 25,
      high: 24010 + i * 25,
      low: 23990 + i * 25,
      close: 24008 + i * 25,
      volume: 10000,
      isClosed: true,
    }));
    const peStream = extractStructuredInstruction(
      {
        eventId: 'evt-pe',
        sessionId: 's1',
        timestampUtc: '2026-12-14T09:44:00.000Z',
        timestampIst: '15:14:00 IST',
        language: 'hinglish',
        text: 'Nifty 24400 PE ko 90 ke upar buy karna',
        sourceProvider: 'SIMULATED_STREAM_EVENTS',
        confidence: 0.95,
        isSimulated: true,
      },
      { referenceTimeUtc: '2026-12-14T09:45:00.000Z' },
    );
    const conflictHybrid = generateTradingSignal({
      index: 'NIFTY 50',
      timeframe: '5m',
      strategyMode: 'hybrid',
      candles: bullLtf,
      htfCandles: bullHtf,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
      latestStreamInstruction: peStream,
    });
    expect(conflictHybrid.marketDirection).toBe('UNCERTAIN');
    expect(conflictHybrid.state).toBe('WAIT');
  });

  it('returns NO_TRADE and null optionCandidate when capital is insufficient', () => {
    const bullCandles: Candle[] = Array.from({ length: 50 }, (_, i) => ({
      time: 1700000000 + i * 300,
      open: 24000 + i * 10,
      high: 24010 + i * 10,
      low: 23995 + i * 10,
      close: 24008 + i * 10,
      volume: 1000,
      isClosed: true,
    }));
    const bullHtf: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      time: 1700000000 + i * 3600,
      open: 24000 + i * 25,
      high: 24010 + i * 25,
      low: 23990 + i * 25,
      close: 24008 + i * 25,
      volume: 10000,
      isClosed: true,
    }));
    const chain = getDemoOptionChain('NIFTY 50');

    const lowCapSig = generateTradingSignal({
      index: 'NIFTY 50',
      timeframe: '5m',
      strategyMode: 'technical_combined',
      candles: bullCandles,
      htfCandles: bullHtf,
      dataFreshness: 'DEMO',
      optionChain: chain,
      riskSettings: {
        ...DEFAULT_RISK_SETTINGS,
        allocatedTradingCapitalInr: 500, // Insufficient for any 75-qty option lot
      },
    });
    expect(lowCapSig.state).toBe('NO_TRADE');
    expect(lowCapSig.optionCandidate).toBeNull();
  });

  it('runs causal baseline backtest and labels underlying index replay clearly', () => {
    const candles = generateDemoCandles('NIFTY 50', '5m', 140);
    const bt = runBacktest({
      request: {
        index: 'NIFTY 50',
        timeframe: '5m',
        strategyMode: 'technical_combined',
        initialCapitalInr: 100000,
        riskPerTradeInr: 2000,
        slippageBps: 10,
        brokeragePerOrderInr: 20,
        isOptionContractBacktest: false,
      },
      candles,
    });
    expect(bt.status).toBe('COMPLETED');
    expect(bt.dataSourceType).toBe('UNDERLYING_INDEX_REPLAY');
    expect(bt.disclosure).toContain('NOT actual option-contract returns');
    expect(bt.equityCurve.length).toBeGreaterThan(0);
  });
});
