'use client';

import React, { useEffect, useState } from 'react';
import { OrderTicket } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function OrderBookPage() {
  const [orders, setOrders] = useState<OrderTicket[]>([]);
  const [mode, setMode] = useState<'PAPER_TRADING' | 'CONFIRMED_LIVE'>('PAPER_TRADING');

  const loadOrders = async () => {
    const res = await fetch(`/api/orders/status?mode=${mode}`);
    if (res.ok) {
      const d = await res.json();
      setOrders(d.orders ?? []);
    }
  };

  useEffect(() => {
    loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const confirmOrder = async (o: OrderTicket) => {
    await fetch('/api/orders/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: o.orderId,
        approvalHash: o.approvalHash,
        explicitConfirm: true,
      }),
    });
    await loadOrders();
  };

  const cancelOrder = async (orderId: string) => {
    await fetch('/api/orders/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    await loadOrders();
  };

  const reconcileOrder = async (orderId: string) => {
    await fetch('/api/orders/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    await loadOrders();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Order Book</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Full order lifecycle ledger with idempotency, safety gates, and separated Paper vs Live books.
          </p>
        </div>
        <div className="flex gap-2">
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
        </div>
      </div>

      <Panel title={mode === 'PAPER_TRADING' ? 'Paper Orders (Simulated)' : 'Live Broker Orders'}>
        {orders.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">No orders in this ledger.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th scope="col" className="py-2 pr-3">Order ID</th>
                  <th scope="col" className="py-2 pr-3">Contract</th>
                  <th scope="col" className="py-2 pr-3">Side</th>
                  <th scope="col" className="py-2 pr-3">Qty</th>
                  <th scope="col" className="py-2 pr-3">Price</th>
                  <th scope="col" className="py-2 pr-3">Status</th>
                  <th scope="col" className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {orders.map((o) => (
                  <tr key={o.orderId}>
                    <td className="py-2 pr-3 font-mono">{o.orderId}</td>
                    <td className="py-2 pr-3 font-mono font-semibold">{o.tradingSymbol}</td>
                    <td className={`py-2 pr-3 font-semibold ${o.side === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {o.side}
                    </td>
                    <td className="py-2 pr-3">{o.filledQuantity}/{o.quantity}</td>
                    <td className="py-2 pr-3">₹{o.averageFillPrice ?? o.limitPrice ?? 'MKT'}</td>
                    <td className="py-2 pr-3 font-semibold">{o.status}</td>
                    <td className="py-2 flex gap-2">
                      {(o.status === 'SUBMITTED' ||
                        o.status === 'ACKNOWLEDGED' ||
                        o.status === 'OPEN' ||
                        o.status === 'PARTIALLY_FILLED' ||
                        o.status === 'UNKNOWN') && (
                        <button
                          type="button"
                          onClick={() => reconcileOrder(o.orderId)}
                          className="rounded border border-cyan-500/40 px-2 py-1 text-[11px] text-cyan-300"
                        >
                          Reconcile
                        </button>
                      )}
                      {o.status === 'AWAITING_CONFIRMATION' && (
                        <>
                          <button
                            type="button"
                            onClick={() => confirmOrder(o)}
                            className="rounded border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-300"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => cancelOrder(o.orderId)}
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
