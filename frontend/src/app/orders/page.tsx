'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { OrderTicket } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function OrderBookPage() {
  const [orders, setOrders] = useState<OrderTicket[]>([]);
  const [mode, setMode] = useState<'PAPER_TRADING' | 'CONFIRMED_LIVE'>('PAPER_TRADING');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    const res = await fetch(`/api/orders/status?mode=${mode}`, { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      setOrders(d.orders ?? []);
    }
  }, [mode]);

  useEffect(() => {
    void loadOrders();
    const onResume = () => {
      if (document.visibilityState === 'visible') void loadOrders();
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('online', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onResume);
    };
  }, [loadOrders]);

  const confirmOrder = async (o: OrderTicket) => {
    setFeedback(null);
    const res = await fetch('/api/orders/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: o.orderId,
        approvalHash: o.approvalHash,
        explicitConfirm: true,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) setFeedback(d.error ?? 'Confirmation failed.');
    await loadOrders();
  };

  const cancelOrder = async (orderId: string) => {
    setFeedback(null);
    const res = await fetch('/api/orders/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) setFeedback(d.error ?? 'Cancel failed.');
    await loadOrders();
  };

  const reconcileOrder = async (orderId: string) => {
    setFeedback(null);
    const res = await fetch('/api/orders/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    const d = await res.json().catch(() => ({}));
    if (d.reconciliation?.message) setFeedback(d.reconciliation.message);
    await loadOrders();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Order Book</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Full order lifecycle ledger with idempotency, broker reconciliation, and separated Paper vs Live ledgers.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['PAPER_TRADING', 'CONFIRMED_LIVE'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                mode === m
                  ? 'border-cyan-500/40 bg-cyan-500/20 text-cyan-300'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {m === 'PAPER_TRADING' ? 'Paper Ledger' : 'Live Broker Ledger'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-cyan-300"
          >
            Sync Book
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-200">
          {feedback}
        </div>
      )}

      <Panel title={mode === 'PAPER_TRADING' ? 'Paper Orders (Simulated)' : 'Live Broker Orders (Authoritative Sync)'}>
        {orders.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">No orders in this ledger.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th scope="col" className="py-2 pr-3">Order / Broker ID</th>
                  <th scope="col" className="py-2 pr-3">Broker</th>
                  <th scope="col" className="py-2 pr-3">Contract</th>
                  <th scope="col" className="py-2 pr-3">Side / Type</th>
                  <th scope="col" className="py-2 pr-3">Qty</th>
                  <th scope="col" className="py-2 pr-3">Price</th>
                  <th scope="col" className="py-2 pr-3">Status</th>
                  <th scope="col" className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {orders.map((o) => (
                  <tr key={o.orderId}>
                    <td className="py-2 pr-3 font-mono text-[11px]">
                      <div>{o.orderId}</div>
                      {o.brokerOrderId && (
                        <div className="text-[10px] text-[var(--text-secondary)]">BRK: {o.brokerOrderId}</div>
                      )}
                    </td>
                    <td className="py-2 pr-3 uppercase text-[11px]">{o.brokerId}</td>
                    <td className="py-2 pr-3 font-mono font-semibold">{o.tradingSymbol}</td>
                    <td className={`py-2 pr-3 font-semibold ${o.side === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {o.side} · {o.orderType}
                    </td>
                    <td className="py-2 pr-3">{o.filledQuantity}/{o.quantity}</td>
                    <td className="py-2 pr-3">
                      {o.averageFillPrice || o.limitPrice ? `₹${o.averageFillPrice ?? o.limitPrice}` : 'MKT'}
                    </td>
                    <td className="py-2 pr-3 font-semibold">{o.status}</td>
                    <td className="py-2 flex flex-wrap gap-1.5">
                      {(o.status === 'SUBMITTED' ||
                        o.status === 'ACKNOWLEDGED' ||
                        o.status === 'OPEN' ||
                        o.status === 'PARTIALLY_FILLED' ||
                        o.status === 'UNKNOWN') && (
                        <>
                          <button
                            type="button"
                            onClick={() => void reconcileOrder(o.orderId)}
                            className="rounded border border-cyan-500/40 px-2 py-1 text-[11px] text-cyan-300"
                          >
                            Reconcile
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancelOrder(o.orderId)}
                            className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {o.status === 'AWAITING_CONFIRMATION' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void confirmOrder(o)}
                            className="rounded border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-300"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancelOrder(o.orderId)}
                            className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                          >
                            Cancel
                          </button>
                        </>
                      )}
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
