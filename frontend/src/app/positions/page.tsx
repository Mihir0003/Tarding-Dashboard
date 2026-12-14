'use client';

import React, { useEffect, useState } from 'react';
import { BrokerId, PositionRecord } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

interface CapabilityMap {
  supportsTrailingStop?: boolean;
  supportsOrderModify?: boolean;
  supportsPartialExit?: boolean;
}

export default function PositionsPage() {
  const [positions, setPositions] = useState<PositionRecord[]>([]);
  const [killSwitch, setKillSwitch] = useState(false);
  const [capabilities, setCapabilities] = useState<Record<BrokerId, CapabilityMap>>({
    mock: { supportsTrailingStop: true, supportsOrderModify: true, supportsPartialExit: true },
    groww: { supportsTrailingStop: false, supportsOrderModify: true, supportsPartialExit: true },
    angel_one: { supportsTrailingStop: false, supportsOrderModify: true, supportsPartialExit: true },
  });

  const load = async () => {
    const [pRes, sRes, bRes] = await Promise.all([
      fetch('/api/brokers/positions'),
      fetch('/api/settings'),
      fetch('/api/brokers/status'),
    ]);
    if (pRes.ok) {
      const p = await pRes.json();
      setPositions(p.positions ?? []);
    }
    if (sRes.ok) {
      const s = await sRes.json();
      setKillSwitch(Boolean(s.emergencyKillSwitch));
    }
    if (bRes.ok) {
      const b = await bRes.json();
      if (b.capabilities) setCapabilities(b.capabilities);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(() => {
      void load();
    }, 5000);
    return () => clearInterval(id);
  }, []);

  const runPaperAction = async (
    action: 'PARTIAL_EXIT' | 'COMPLETE_EXIT' | 'MOVE_SL_BREAKEVEN',
    positionId: string,
  ) => {
    await fetch('/api/paper-trading', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, positionId }),
    });
    await load();
  };

  const applyTrailingStop = async (p: PositionRecord) => {
    const trailed = Number(Math.max(p.stopLoss ?? 0, p.currentMarketPrice * 0.9).toFixed(2));
    await fetch('/api/orders/modify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positionId: p.positionId, stopLoss: trailed }),
    });
    await load();
  };

  const toggleKillSwitch = async () => {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emergencyKillSwitch: !killSwitch }),
    });
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">My Positions</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Software-monitored stops do not guarantee execution on gaps. Exiting reduces only remaining long quantity.
          </p>
        </div>
        <button
          type="button"
          onClick={toggleKillSwitch}
          className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
            killSwitch
              ? 'border-red-500 bg-red-500/20 text-red-300'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
          }`}
        >
          {killSwitch ? 'Emergency Lock ACTIVE (Click to Release)' : 'Activate Emergency Trading Lock'}
        </button>
      </div>

      <Panel title="Open Positions">
        {positions.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">No open positions.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th scope="col" className="py-2 pr-3">Contract</th>
                  <th scope="col" className="py-2 pr-3">Mode</th>
                  <th scope="col" className="py-2 pr-3">Qty</th>
                  <th scope="col" className="py-2 pr-3">Avg</th>
                  <th scope="col" className="py-2 pr-3">CMP</th>
                  <th scope="col" className="py-2 pr-3">SL / T1</th>
                  <th scope="col" className="py-2 pr-3">Unrealized P&L</th>
                  <th scope="col" className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {positions.map((p) => (
                  <tr key={p.positionId}>
                    <td className="py-2 pr-3 font-mono font-semibold">{p.tradingSymbol}</td>
                    <td className="py-2 pr-3">{p.executionMode}</td>
                    <td className="py-2 pr-3">{p.remainingQuantity}</td>
                    <td className="py-2 pr-3">₹{p.averageEntryPrice}</td>
                    <td className="py-2 pr-3">₹{p.currentMarketPrice}</td>
                    <td className="py-2 pr-3">
                      ₹{p.stopLoss ?? '—'} / ₹{p.target1 ?? '—'}
                    </td>
                    <td
                      className={`py-2 pr-3 font-semibold ${
                        p.unrealizedPnlInr >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      ₹{p.unrealizedPnlInr.toFixed(2)}
                    </td>
                    <td className="py-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => runPaperAction('MOVE_SL_BREAKEVEN', p.positionId)}
                        className="rounded border border-cyan-500/40 px-2 py-1 text-[11px] text-cyan-300"
                      >
                        SL to BE
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTrailingStop(p)}
                        disabled={capabilities[p.brokerId]?.supportsTrailingStop === false}
                        title={
                          capabilities[p.brokerId]?.supportsTrailingStop === false
                            ? 'Broker-native trailing stop unsupported for this broker adapter'
                            : 'Adjust stop loss dynamically'
                        }
                        className={`rounded border px-2 py-1 text-[11px] ${
                          capabilities[p.brokerId]?.supportsTrailingStop === false
                            ? 'cursor-not-allowed border-[var(--border-subtle)] text-[var(--text-secondary)] opacity-50'
                            : 'border-emerald-500/40 text-emerald-300'
                        }`}
                      >
                        {capabilities[p.brokerId]?.supportsTrailingStop === false
                          ? 'Trail SL (Unsupported)'
                          : 'Trail SL'}
                      </button>
                      <button
                        type="button"
                        onClick={() => runPaperAction('PARTIAL_EXIT', p.positionId)}
                        className="rounded border border-amber-500/40 px-2 py-1 text-[11px] text-amber-300"
                      >
                        Partial Exit
                      </button>
                      <button
                        type="button"
                        onClick={() => runPaperAction('COMPLETE_EXIT', p.positionId)}
                        className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                      >
                        Exit All
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
