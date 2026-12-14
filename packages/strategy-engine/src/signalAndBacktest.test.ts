import { describe, expect, it } from 'vitest';
import { generateDemoCandles, getDemoOptionChain, DEFAULT_RISK_SETTINGS } from './demoData.js';
import { generateTradingSignal } from './signalEngine.js';
import { runBacktest } from './backtester.js';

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

  it('blocks signal generation on STALE market data', () => {
    const candles = generateDemoCandles('SENSEX', '5m', 60);
    const chain = getDemoOptionChain('SENSEX');
    const sig = generateTradingSignal({
      index: 'SENSEX',
      timeframe: '5m',
      strategyMode: 'hybrid',
      candles,
      dataFreshness: 'STALE',
      optionChain: chain,
      riskSettings: DEFAULT_RISK_SETTINGS,
    });
    expect(sig.state).toBe('NO_TRADE');
    expect(sig.confirmationStatus).toBe('INVALIDATED');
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
