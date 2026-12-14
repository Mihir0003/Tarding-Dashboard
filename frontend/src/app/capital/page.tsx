'use client';

import React, { useEffect, useState } from 'react';
import { CapitalRiskSettings, PositionSizingResult } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function CapitalManagementPage() {
  const [settings, setSettings] = useState<CapitalRiskSettings | null>(null);
  const [premium, setPremium] = useState(100);
  const [stopLoss, setStopLoss] = useState(80);
  const [target, setTarget] = useState(140);
  const [lotSize, setLotSize] = useState(75);
  const [result, setResult] = useState<PositionSizingResult | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/settings').then(async (r) => {
      const d = await r.json().catch(() => null);
      if (r.ok && d?.riskSettings) {
        setSettings(d.riskSettings);
      } else {
        setSavedMsg(d?.error ?? 'Sign in at /login to load saved capital settings.');
      }
    });
  }, []);

  const calculate = async () => {
    if (!settings) return;
    const res = await fetch('/api/capital/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        index: lotSize === 20 ? 'SENSEX' : 'NIFTY 50',
        optionPremiumInr: premium,
        stopLossPremiumInr: stopLoss,
        targetPremiumInr: target,
        lotSize,
        settings,
      }),
    });
    if (res.ok) {
      setResult(await res.json());
    }
  };

  useEffect(() => {
    if (settings) calculate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ riskSettings: settings }),
    });
    if (res.ok) {
      setSavedMsg('Capital and risk limits updated.');
      await calculate();
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Capital & Risk Management</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Position sizing enforces affordability, per-trade risk ceiling, daily loss limit, and index exposure caps. Naked option selling is permanently disabled.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Capital & Risk Limits">
          {settings && (
            <form onSubmit={saveSettings} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {(
                [
                  ['totalAvailableCapitalInr', 'Total Available Capital (₹)'],
                  ['allocatedTradingCapitalInr', 'Allocated Trading Capital (₹)'],
                  ['maxRiskPerTradeInr', 'Max Risk Per Trade (₹)'],
                  ['maxDailyLossInr', 'Max Daily Loss (₹)'],
                  ['maxTradesPerDay', 'Max Trades Per Day'],
                  ['maxOpenPositions', 'Max Open Positions'],
                  ['maxExposurePerIndexInr', 'Max Exposure Per Index (₹)'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="space-y-1">
                  <span className="text-[var(--text-secondary)]">{label}</span>
                  <input
                    type="number"
                    value={settings[field]}
                    onChange={(e) =>
                      setSettings({ ...settings, [field]: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
                  />
                </label>
              ))}
              <div className="sm:col-span-2 flex items-center justify-between pt-2">
                <span className="text-amber-400">Naked Option Selling: DISABLED</span>
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-4 py-2 font-semibold text-cyan-300"
                >
                  Save Risk Limits
                </button>
              </div>
              {savedMsg && <p className="sm:col-span-2 text-emerald-400">{savedMsg}</p>}
            </form>
          )}
        </Panel>

        <Panel title="Position Size & Conditional P&L Calculator">
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Entry Premium (₹)</span>
                <input
                  type="number"
                  value={premium}
                  onChange={(e) => setPremium(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Stop-Loss Premium (₹)</span>
                <input
                  type="number"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Target Premium (₹)</span>
                <input
                  type="number"
                  value={target}
                  onChange={(e) => setTarget(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Lot Size (from contract)</span>
                <input
                  type="number"
                  value={lotSize}
                  onChange={(e) => setLotSize(Math.max(1, Number(e.target.value)))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={calculate}
              className="w-full rounded-lg bg-cyan-500/20 border border-cyan-500/40 py-2 font-semibold text-cyan-300"
            >
              Calculate Permissible Lots & Risk
            </button>

            {result && (
              <div className="terminal-panel-elevated rounded-lg p-3 space-y-1.5 tabular-nums">
                <div className="flex justify-between font-bold">
                  <span>Decision</span>
                  <span className={result.decision === 'ALLOW_TRADE' ? 'text-emerald-400' : 'text-red-400'}>
                    {result.decision}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Affordable / Risk-Adjusted / Permissible Lots</span>
                  <span className="font-mono">
                    {result.affordableLots} / {result.riskAdjustedLots} / {result.permissibleLots} ({result.quantity} qty)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Required Premium</span>
                  <span className="font-mono">₹{result.requiredPremiumInr}</span>
                </div>
                <div className="flex justify-between">
                  <span>Est. Brokerage + Taxes + Slippage</span>
                  <span className="font-mono">
                    ₹{(result.estimatedBrokerageInr + result.estimatedTaxesAndChargesInr + result.estimatedSlippageInr).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Potential Loss at Stop</span>
                  <span className="font-mono text-red-400">₹{result.potentialLossAtStopInr}</span>
                </div>
                <div className="flex justify-between">
                  <span>Conditional Target Profit (R:R {result.riskRewardRatio})</span>
                  <span className="font-mono text-emerald-400">₹{result.conditionalTargetProfitInr}</span>
                </div>
                {result.blockedReason && (
                  <p className="text-red-400 pt-1">{result.blockedReason}</p>
                )}
                <p className="text-[10px] text-[var(--text-muted)] pt-1">{result.stopLossDisclosure}</p>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
