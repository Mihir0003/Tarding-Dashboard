'use client';

import React, { useEffect, useState } from 'react';
import { BrokerAccountSummary, BrokerId } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

interface ComplianceChecklist {
  brokerAuthorized: boolean;
  staticIpSatisfied: boolean;
  marketSessionValid: boolean;
  instrumentVerified: boolean;
  availableFundsVerified: boolean;
  riskLimitsPassed: boolean;
  dailyLossLimitOk: boolean;
  quoteFresh: boolean;
  explicitOrderApproved: boolean;
  liveKillSwitchUnlocked: boolean;
  allPassed: boolean;
  blockers: string[];
}

interface BrokerCapabilitiesView {
  supportsLiveQuotes: boolean;
  supportsHistoricalCandles: boolean;
  supportsOptionChain: boolean;
  supportsNativeStopLoss: boolean;
  supportsTrailingStop: boolean;
  supportsOrderModify: boolean;
  supportsPartialExit: boolean;
  notes?: string;
}

export default function BrokersPage() {
  const [brokers, setBrokers] = useState<BrokerAccountSummary[]>([]);
  const [activeBroker, setActiveBroker] = useState<BrokerId>('mock');
  const [activeDataProvider, setActiveDataProvider] = useState<BrokerId>('mock');
  const [compliance, setCompliance] = useState<Record<'groww' | 'angel_one', ComplianceChecklist> | null>(null);
  const [capabilities, setCapabilities] = useState<Record<BrokerId, BrokerCapabilitiesView> | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadBrokers = async () => {
    const res = await fetch('/api/brokers/status');
    if (res.ok) {
      const d = await res.json();
      setBrokers(d.brokers ?? []);
      setActiveBroker(d.activeExecutionBroker ?? 'mock');
      setActiveDataProvider(d.activeMarketDataProvider ?? 'mock');
      setCompliance(d.compliance ?? null);
      setCapabilities(d.capabilities ?? null);
    }
  };

  useEffect(() => {
    loadBrokers();
  }, []);

  const handleSelectActive = async (
    brokerId: BrokerId,
    target: 'execution' | 'data',
  ) => {
    setMessage(null);
    const res = await fetch('/api/brokers/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brokerId,
        setAsActiveExecution: target === 'execution',
        setAsActiveMarketData: target === 'data',
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMessage(d.error ?? 'Failed to switch broker.');
      return;
    }
    setMessage(
      `Active ${target === 'execution' ? 'execution broker' : 'market data provider'} set to ${brokerId}.`,
    );
    await loadBrokers();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">My Brokers & Compliance Gates</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Official Groww Trade API v1 & Angel One SmartAPI integrations. Credentials live exclusively in secure server env/stores—never imitation password forms or browser localStorage.
          </p>
        </div>
        <button
          type="button"
          onClick={loadBrokers}
          className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300"
        >
          Sync Broker Status
        </button>
      </div>

      {message && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {brokers.map((b) => (
          <Panel
            key={b.brokerId}
            title={b.displayName}
            subtitle={b.apiAccessStatus}
            right={
              <span
                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                  b.status === 'CONNECTED'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                {b.status}
              </span>
            }
          >
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Available Funds</span>
                <span className="font-mono font-semibold">
                  ₹{b.availableFundsInr.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Market Data Permission</span>
                <span>{b.marketDataPermission ? 'Granted' : 'Unavailable'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Execution Permission</span>
                <span>{b.executionPermission ? 'Granted' : 'Locked'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">SEBI Static IP Required</span>
                <span>
                  {b.staticIpRequired
                    ? b.staticIpConfigured
                      ? 'Yes (Configured)'
                      : 'Yes (Not Configured)'
                    : 'No'}
                </span>
              </div>
              <p className="rounded bg-[var(--bg-panel-elevated)] p-2 text-[11px] text-[var(--text-secondary)]">
                {b.notes}
              </p>

              {capabilities?.[b.brokerId] && (
                <div className="rounded border border-[var(--border-subtle)] p-2 text-[11px] space-y-1">
                  <div className="font-semibold text-[var(--text-secondary)]">Supported API Capabilities</div>
                  <div className="grid grid-cols-2 gap-1 text-[10px]">
                    <span>Quotes: {capabilities[b.brokerId].supportsLiveQuotes ? 'YES' : 'NO'}</span>
                    <span>Candles: {capabilities[b.brokerId].supportsHistoricalCandles ? 'YES' : 'NO'}</span>
                    <span>Option Chain: {capabilities[b.brokerId].supportsOptionChain ? 'YES' : 'NO'}</span>
                    <span>Native SL: {capabilities[b.brokerId].supportsNativeStopLoss ? 'YES' : 'NO'}</span>
                    <span>Trailing Stop: {capabilities[b.brokerId].supportsTrailingStop ? 'YES' : 'UNSUPPORTED'}</span>
                    <span>Modify/Partial: {capabilities[b.brokerId].supportsOrderModify ? 'YES' : 'NO'}</span>
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSelectActive(b.brokerId, 'execution')}
                  disabled={activeBroker === b.brokerId}
                  className={`flex-1 rounded-lg border py-2 font-semibold ${
                    activeBroker === b.brokerId
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                  }`}
                >
                  {activeBroker === b.brokerId ? 'Active Execution' : 'Set Execution'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectActive(b.brokerId, 'data')}
                  disabled={activeDataProvider === b.brokerId}
                  className={`rounded-lg border px-3 py-2 font-semibold ${
                    activeDataProvider === b.brokerId
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {activeDataProvider === b.brokerId ? 'Active Data' : 'Use Data'}
                </button>
              </div>
            </div>
          </Panel>
        ))}
      </div>

      {compliance && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(['groww', 'angel_one'] as const).map((id) => {
            const c = compliance[id];
            return (
              <Panel
                key={id}
                title={`${id === 'groww' ? 'Groww' : 'Angel One'} Pre-Live Compliance Gate`}
                right={
                  <span className={c.allPassed ? 'text-emerald-400 text-xs font-bold' : 'text-amber-400 text-xs font-bold'}>
                    {c.allPassed ? 'ALL CHECKS PASSED' : 'LIVE LOCKED'}
                  </span>
                }
              >
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <div>Broker Auth: <strong>{c.brokerAuthorized ? 'YES' : 'NO'}</strong></div>
                  <div>Static IP: <strong>{c.staticIpSatisfied ? 'YES' : 'NO'}</strong></div>
                  <div>Market Session: <strong>{c.marketSessionValid ? 'OPEN' : 'CLOSED'}</strong></div>
                  <div>Funds Verified: <strong>{c.availableFundsVerified ? 'YES' : 'NO'}</strong></div>
                  <div>Kill Switch Unlocked: <strong>{c.liveKillSwitchUnlocked ? 'YES' : 'NO'}</strong></div>
                  <div>Risk & Daily Loss: <strong>{c.riskLimitsPassed && c.dailyLossLimitOk ? 'OK' : 'BLOCKED'}</strong></div>
                </div>
                {c.blockers.length > 0 && (
                  <ul className="mt-2 list-disc pl-4 text-[11px] text-amber-300 space-y-0.5">
                    {c.blockers.map((blk, i) => (
                      <li key={i}>{blk}</li>
                    ))}
                  </ul>
                )}
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
