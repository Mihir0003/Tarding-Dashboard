'use client';

import React, { useEffect, useState } from 'react';
import { TradeJournalEntry } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function TradeJournalPage() {
  const [entries, setEntries] = useState<TradeJournalEntry[]>([]);
  const [strategyFilter, setStrategyFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');

  useEffect(() => {
    fetch(
      `/api/trades/history?strategy=${encodeURIComponent(strategyFilter)}&executionMode=${encodeURIComponent(modeFilter)}`,
    ).then(async (r) => {
      if (!r.ok) {
        setEntries([]);
        return;
      }
      const d = await r.json().catch(() => null);
      setEntries(Array.isArray(d?.entries) ? d.entries : []);
    });
  }, [strategyFilter, modeFilter]);

  const csvCell = (val: unknown) => {
    const str = String(val ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const exportCsv = () => {
    const header = [
      'JournalId',
      'DateIST',
      'Broker',
      'Mode',
      'Strategy',
      'Index',
      'Contract',
      'Qty',
      'Entry',
      'Exit',
      'RealizedPnl',
      'Charges',
      'ExitReason',
    ].join(',');
    const rows = entries.map((e) =>
      [
        e.journalId,
        e.tradeDateIst,
        e.brokerId,
        e.executionMode,
        e.strategySource,
        e.index,
        e.contract,
        e.quantity,
        e.entryPremium,
        e.exitPremium ?? '',
        e.realizedPnlInr,
        e.chargesInr,
        e.exitReason ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `liquidity-intelligence-journal-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Trade Journal</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Complete audit of executed trades, signal evidence, transcript excerpts, and charges.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by execution mode"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Modes</option>
            <option value="PAPER_TRADING">Paper Trading</option>
            <option value="CONFIRMED_LIVE">Confirmed Live</option>
          </select>
          <select
            aria-label="Filter by strategy"
            value={strategyFilter}
            onChange={(e) => setStrategyFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Strategies</option>
            <option value="hybrid">Hybrid</option>
            <option value="technical_combined">Technical</option>
            <option value="youtube_stream">YouTube Stream</option>
          </select>
          <button
            type="button"
            onClick={exportCsv}
            className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-3 py-1.5 text-xs font-semibold text-cyan-300"
          >
            Export CSV
          </button>
        </div>
      </div>

      <Panel title="Recorded Trades">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th scope="col" className="py-2 pr-3">Date (IST)</th>
                <th scope="col" className="py-2 pr-3">Contract</th>
                <th scope="col" className="py-2 pr-3">Mode</th>
                <th scope="col" className="py-2 pr-3">Strategy</th>
                <th scope="col" className="py-2 pr-3">Qty</th>
                <th scope="col" className="py-2 pr-3">Entry / Exit</th>
                <th scope="col" className="py-2 pr-3">Net P&L</th>
                <th scope="col" className="py-2">Exit Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {entries.map((e) => (
                <tr key={e.journalId}>
                  <td className="py-2 pr-3">{e.tradeDateIst}</td>
                  <td className="py-2 pr-3 font-mono font-semibold">{e.contract}</td>
                  <td className="py-2 pr-3">{e.executionMode}</td>
                  <td className="py-2 pr-3">{e.strategySource}</td>
                  <td className="py-2 pr-3">{e.quantity}</td>
                  <td className="py-2 pr-3">₹{e.entryPremium} / ₹{e.exitPremium ?? '—'}</td>
                  <td className={`py-2 pr-3 font-semibold ${e.realizedPnlInr >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    ₹{e.realizedPnlInr.toFixed(2)}
                  </td>
                  <td className="py-2">{e.exitReason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
