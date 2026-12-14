'use client';

import React, { useEffect, useState } from 'react';
import { DailyReport } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function PerformanceAnalyticsPage() {
  const [report, setReport] = useState<DailyReport | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/reports/daily').then(async (r) => {
      const d = await r.json().catch(() => null);
      if (r.ok && d && Array.isArray(d.breakdownByStrategy)) {
        setReport(d);
      } else {
        setAuthError(d?.error ?? 'Sign in at /login to view analytics and reports.');
      }
    });
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Performance Analytics & Daily Reports</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Separated reporting across Technical, YouTube Stream, Hybrid, Paper Trading, and Live Broker ledgers.
        </p>
      </div>

      {authError && !report && (
        <Panel title="Authentication Required">
          <p className="text-xs text-amber-400">{authError}</p>
        </Panel>
      )}

      {report && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Panel title="Report Date (IST)" subtitle={report.isSimulated ? 'Simulated Demo' : 'Live'}>
              <p className="text-xl font-bold tabular-nums">{report.reportDateIst}</p>
            </Panel>
            <Panel title="Total Trades">
              <p className="text-xl font-bold tabular-nums">
                {report.totalTrades} ({report.winningTrades}W / {report.losingTrades}L)
              </p>
            </Panel>
            <Panel title="Gross P&L / Charges">
              <p className="text-xl font-bold tabular-nums">
                ₹{report.grossPnlInr} / ₹{report.totalChargesInr}
              </p>
            </Panel>
            <Panel title="Net P&L">
              <p className={`text-xl font-bold tabular-nums ${report.netPnlInr >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                ₹{report.netPnlInr}
              </p>
            </Panel>
          </div>

          <Panel title="Strategy & Execution Mode Breakdown">
            <div className="space-y-2 text-xs">
              {report.breakdownByStrategy.map((b, idx) => (
                <div key={idx} className="flex items-center justify-between terminal-panel-elevated rounded-lg p-2.5">
                  <span>{b.strategySource} ({b.executionMode})</span>
                  <span className="font-mono font-semibold">
                    {b.trades} trade(s) • ₹{b.netPnlInr}
                  </span>
                </div>
              ))}
            </div>
            <ul className="mt-3 list-disc pl-5 text-xs text-[var(--text-secondary)] space-y-1">
              {report.observations.map((obs, i) => (
                <li key={i}>{obs}</li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}
