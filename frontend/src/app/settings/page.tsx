'use client';

import React, { useEffect, useState } from 'react';
import {
  ExecutionMode,
  IndicatorConfig,
  StrategyMode,
} from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function SettingsPage() {
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('PAPER_TRADING');
  const [strategyMode, setStrategyMode] = useState<StrategyMode>('hybrid');
  const [indicators, setIndicators] = useState<IndicatorConfig | null>(null);
  const [liveEnvEnabled, setLiveEnvEnabled] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/settings').then(async (r) => {
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) {
        setStatusMsg(d?.error ?? 'Sign in at /login to load or update platform settings.');
        return;
      }
      if (d.executionMode) setExecutionMode(d.executionMode);
      if (d.strategyMode) setStrategyMode(d.strategyMode);
      if (d.indicators) setIndicators(d.indicators);
      setLiveEnvEnabled(Boolean(d.liveTradingEnvEnabled));
    });
  }, []);

  const save = async () => {
    setStatusMsg(null);
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ executionMode, strategyMode, indicators }),
    });
    const d = await res.json();
    setStatusMsg(res.ok ? 'Settings saved.' : d.error ?? 'Failed to save.');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Platform Settings</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Execution safety locks, strategy defaults, and configurable technical filters.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Execution & Strategy Mode">
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Execution Mode</span>
              <select
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value as ExecutionMode)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
              >
                <option value="MONITOR_ONLY">Mode 1: Monitor Only (No Orders)</option>
                <option value="PAPER_TRADING">Mode 2: Automatic Paper Trading</option>
                <option value="CONFIRMED_LIVE" disabled={!liveEnvEnabled}>
                  Mode 3: Confirmed Live Trading {!liveEnvEnabled ? '(Locked by LIVE_TRADING_ENABLED=false)' : ''}
                </option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Default Strategy Mode</span>
              <select
                value={strategyMode}
                onChange={(e) => setStrategyMode(e.target.value as StrategyMode)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
              >
                <option value="hybrid">Hybrid Strategy</option>
                <option value="technical_combined">Technical Combined</option>
                <option value="youtube_stream">YouTube Stream</option>
                <option value="technical_liquidity_hunter">Liquidity Hunter (Pine Guarded)</option>
                <option value="technical_htf_cisd">HTF Sweep CISD (Pine Guarded)</option>
              </select>
            </label>
          </div>
        </Panel>

        <Panel title="Optional Technical Filters">
          {indicators && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {(Object.keys(indicators) as (keyof IndicatorConfig)[]).map((key) => (
                <label key={key} className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={indicators[key]}
                    onChange={(e) =>
                      setIndicators({ ...indicators, [key]: e.target.checked })
                    }
                    className="accent-cyan-400"
                  />
                  <span>{key}</span>
                </label>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-4 py-2 text-xs font-semibold text-cyan-300"
        >
          Save Settings
        </button>
        {statusMsg && <span className="text-xs text-amber-300">{statusMsg}</span>}
      </div>
    </div>
  );
}
