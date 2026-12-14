'use client';

import React, { useEffect, useState } from 'react';
import { BrokerAccountSummary, BrokerId } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function BrokersPage() {
  const [brokers, setBrokers] = useState<BrokerAccountSummary[]>([]);
  const [activeBroker, setActiveBroker] = useState<BrokerId>('mock');
  const [message, setMessage] = useState<string | null>(null);

  const loadBrokers = async () => {
    const res = await fetch('/api/brokers/status');
    if (res.ok) {
      const d = await res.json();
      setBrokers(d.brokers ?? []);
      setActiveBroker(d.activeExecutionBroker ?? 'mock');
    }
  };

  useEffect(() => {
    loadBrokers();
  }, []);

  const handleSelectActive = async (brokerId: BrokerId) => {
    setMessage(null);
    const res = await fetch('/api/brokers/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brokerId, setAsActiveExecution: true }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMessage(d.error ?? 'Failed to switch broker.');
      return;
    }
    setMessage(`Active execution broker set to ${brokerId}.`);
    await loadBrokers();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">My Brokers</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Multi-broker abstraction (MockBroker, Groww Trading API, Angel One SmartAPI). Orders never auto-switch or duplicate across brokers.
        </p>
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
                <span className="text-[var(--text-secondary)]">Static IP Required</span>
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

              <button
                type="button"
                onClick={() => handleSelectActive(b.brokerId)}
                disabled={activeBroker === b.brokerId}
                className={`w-full rounded-lg border py-2 font-semibold ${
                  activeBroker === b.brokerId
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                }`}
              >
                {activeBroker === b.brokerId ? 'Active Execution Broker' : `Use ${b.displayName}`}
              </button>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
