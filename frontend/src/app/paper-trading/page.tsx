'use client';

import React, { useEffect, useState } from 'react';
import { OrderTicket, PositionRecord, TradeJournalEntry } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function PaperTradingPage() {
  const [positions, setPositions] = useState<PositionRecord[]>([]);
  const [orders, setOrders] = useState<OrderTicket[]>([]);
  const [journal, setJournal] = useState<TradeJournalEntry[]>([]);

  const load = async () => {
    const res = await fetch('/api/paper-trading');
    if (res.ok) {
      const d = await res.json();
      setPositions(d.positions ?? []);
      setOrders(d.orders ?? []);
      setJournal(d.journal ?? []);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetDemo = async () => {
    await fetch('/api/paper-trading', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'RESET_DEMO' }),
    });
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Paper Trading Simulator</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Simulated MockBroker environment with estimated charges & slippage. Strictly isolated from live broker ledgers.
          </p>
        </div>
        <button
          type="button"
          onClick={resetDemo}
          className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300"
        >
          Reset Demo Paper State
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="Simulated Open Positions">
          <p className="text-2xl font-bold tabular-nums">{positions.length}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            Unrealized: ₹{positions.reduce((s, p) => s + p.unrealizedPnlInr, 0).toFixed(2)}
          </p>
        </Panel>
        <Panel title="Simulated Orders">
          <p className="text-2xl font-bold tabular-nums">{orders.length}</p>
          <p className="text-xs text-[var(--text-secondary)]">Isolated MockBroker order ledger</p>
        </Panel>
        <Panel title="Paper Closed Trades">
          <p className="text-2xl font-bold tabular-nums">{journal.length}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            Realized Net: ₹{journal.reduce((s, j) => s + j.realizedPnlInr, 0).toFixed(2)}
          </p>
        </Panel>
      </div>
    </div>
  );
}
