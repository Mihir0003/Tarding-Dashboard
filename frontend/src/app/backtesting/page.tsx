'use client';

import React, { useState } from 'react';
import {
  BacktestResult,
  IndexSymbol,
  StrategyMode,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function BacktestingPage() {
  const [index, setIndex] = useState<IndexSymbol>('NIFTY 50');
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [strategyMode, setStrategyMode] = useState<StrategyMode>('technical_combined');
  const [initialCapitalInr, setInitialCapitalInr] = useState(100000);
  const [riskPerTradeInr, setRiskPerTradeInr] = useState(2000);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    try {
      const res = await fetch('/api/strategy/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          index,
          timeframe,
          strategyMode,
          initialCapitalInr,
          riskPerTradeInr,
          slippageBps: 10,
          brokeragePerOrderInr: 20,
          isOptionContractBacktest: false,
        }),
      });
      if (res.ok) setResult(await res.json());
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Strategy Backtesting</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Causal historical replay with conservative intrabar SL-before-TP execution. Original Pine Script modes stay blocked until `.pine` files are added.
        </p>
      </div>

      <Panel title="Backtest Parameters">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">Index</span>
            <select
              value={index}
              onChange={(e) => setIndex(e.target.value as IndexSymbol)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
            >
              <option value="NIFTY 50">NIFTY 50</option>
              <option value="SENSEX">SENSEX</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">Timeframe</span>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as Timeframe)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
            >
              {['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d'].map((tf) => (
                <option key={tf} value={tf}>{tf}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">Strategy</span>
            <select
              value={strategyMode}
              onChange={(e) => setStrategyMode(e.target.value as StrategyMode)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
            >
              <option value="technical_combined">Combined Technical Baseline</option>
              <option value="hybrid">Hybrid Baseline</option>
              <option value="technical_liquidity_hunter">Liquidity Hunter (Pine Guarded)</option>
              <option value="technical_htf_cisd">HTF Sweep CISD (Pine Guarded)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">Capital (₹)</span>
            <input
              type="number"
              value={initialCapitalInr}
              onChange={(e) => setInitialCapitalInr(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
            />
          </label>
          <div className="flex items-end gap-2">
            <label className="flex-1 space-y-1">
              <span className="text-[var(--text-secondary)]">Risk/Trade (₹)</span>
              <input
                type="number"
                value={riskPerTradeInr}
                onChange={(e) => setRiskPerTradeInr(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
              />
            </label>
            <button
              type="button"
              onClick={run}
              disabled={running}
              className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-4 py-2 font-semibold text-cyan-300"
            >
              {running ? 'Running...' : 'Run'}
            </button>
          </div>
        </div>
      </Panel>

      {result && (
        <Panel
          title={`Backtest Result • ${result.status}`}
          subtitle={result.dataSourceType}
        >
          {result.status === 'BLOCKED_MISSING_PINE_SOURCE' ? (
            <p className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              {result.blockedReason}
            </p>
          ) : (
            <div className="space-y-4 text-xs">
              <p className="rounded border border-cyan-500/30 bg-cyan-500/10 p-2.5 text-cyan-200">
                {result.disclosure}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 tabular-nums">
                <div><span className="block text-[var(--text-secondary)]">Trades</span><strong>{result.metrics.totalTrades}</strong></div>
                <div><span className="block text-[var(--text-secondary)]">Win Rate</span><strong>{result.metrics.winRatePct}%</strong></div>
                <div><span className="block text-[var(--text-secondary)]">Net P&L</span><strong className={result.metrics.netPnlInr >= 0 ? 'text-emerald-400' : 'text-red-400'}>₹{result.metrics.netPnlInr}</strong></div>
                <div><span className="block text-[var(--text-secondary)]">Profit Factor</span><strong>{result.metrics.profitFactor}</strong></div>
                <div><span className="block text-[var(--text-secondary)]">Max Drawdown</span><strong className="text-red-400">₹{result.metrics.maxDrawdownInr} ({result.metrics.maxDrawdownPct}%)</strong></div>
                <div><span className="block text-[var(--text-secondary)]">Avg R / Expectancy</span><strong>{result.metrics.averageRMultiple}R / ₹{result.metrics.expectancyInr}</strong></div>
              </div>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
