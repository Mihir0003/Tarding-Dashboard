'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BrokerId, OrderTicket, PositionRecord } from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

interface CapabilityMap {
  supportsTrailingStop?: boolean;
  supportsOrderModify?: boolean;
  supportsPartialExit?: boolean;
}

export default function PositionsPage() {
  const [positions, setPositions] = useState<PositionRecord[]>([]);
  const [mode, setMode] = useState<'PAPER_TRADING' | 'CONFIRMED_LIVE'>('PAPER_TRADING');
  const [killSwitch, setKillSwitch] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exitTicket, setExitTicket] = useState<OrderTicket | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<Record<BrokerId, CapabilityMap>>({
    mock: { supportsTrailingStop: true, supportsOrderModify: true, supportsPartialExit: true },
    groww: { supportsTrailingStop: false, supportsOrderModify: true, supportsPartialExit: true },
    angel_one: { supportsTrailingStop: false, supportsOrderModify: true, supportsPartialExit: true },
  });

  const load = useCallback(async () => {
    setErrorMsg(null);
    const [pRes, sRes, bRes] = await Promise.all([
      fetch(`/api/brokers/positions?mode=${mode}`, { cache: 'no-store' }),
      fetch('/api/settings', { cache: 'no-store' }),
      fetch('/api/brokers/status', { cache: 'no-store' }),
    ]);
    const p = await pRes.json().catch(() => ({}));
    if (pRes.ok) {
      setPositions(p.positions ?? []);
    } else {
      setPositions([]);
      setErrorMsg(p.error ?? 'Live positions unavailable.');
    }
    if (sRes.ok) {
      const s = await sRes.json();
      setKillSwitch(Boolean(s.emergencyKillSwitch));
    }
    if (bRes.ok) {
      const b = await bRes.json();
      if (b.capabilities) setCapabilities(b.capabilities);
    }
  }, [mode]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      void load();
    }, 5000);
    const onResume = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onResume);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [load]);

  const runPaperAction = async (
    action: 'PARTIAL_EXIT' | 'COMPLETE_EXIT' | 'MOVE_SL_BREAKEVEN',
    positionId: string,
  ) => {
    setFeedback(null);
    await fetch('/api/paper-trading', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, positionId }),
    });
    await load();
  };

  const previewLiveExit = async (p: PositionRecord, partial: boolean) => {
    setFeedback(null);
    const totalLots = Math.max(1, Math.floor(p.remainingQuantity / Math.max(1, p.lotSize)));
    const exitLots = partial && totalLots > 1 ? Math.max(1, Math.floor(totalLots / 2)) : totalLots;
    const res = await fetch('/api/orders/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: `exit-${p.positionId}-${Date.now()}`,
        brokerId: p.brokerId,
        executionMode: 'CONFIRMED_LIVE',
        side: 'SELL',
        index: p.index,
        exchange: p.exchange,
        tradingSymbol: p.tradingSymbol,
        instrumentToken: p.instrumentToken,
        strike: p.strike > 0 ? p.strike : 1,
        expiry: p.expiry || 'CURRENT',
        optionType: p.optionType,
        lots: exitLots,
        orderType: 'LIMIT',
        limitPrice: Math.max(0.05, p.currentMarketPrice || p.averageEntryPrice),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback(typeof d.error === 'string' ? d.error : 'Unable to preview exit order.');
      return;
    }
    setExitTicket(d.ticket);
  };

  const confirmLiveExit = async () => {
    if (!exitTicket) return;
    const res = await fetch('/api/orders/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: exitTicket.orderId,
        approvalHash: exitTicket.approvalHash,
        explicitConfirm: true,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback(typeof d.error === 'string' ? d.error : 'Exit confirmation blocked.');
      return;
    }
    setFeedback(
      `Exit order ${d.order?.status}: ${d.order?.quantity} ${d.order?.tradingSymbol}`,
    );
    setExitTicket(null);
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
            Software-monitored stops do not guarantee execution on gaps. Exiting validates unencumbered long quantity so accidental short options are blocked.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['PAPER_TRADING', 'CONFIRMED_LIVE'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setExitTicket(null);
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                mode === m
                  ? 'border-cyan-500/40 bg-cyan-500/20 text-cyan-300'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {m === 'PAPER_TRADING' ? 'Paper Positions' : 'Live Broker Positions'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void toggleKillSwitch()}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
              killSwitch
                ? 'border-red-500 bg-red-500/20 text-red-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {killSwitch ? 'Emergency Lock ACTIVE (Release)' : 'Emergency Trading Lock'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          {errorMsg}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-200">
          {feedback}
        </div>
      )}

      {exitTicket && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
          <div className="font-bold text-amber-300">
            Confirm Live SELL Exit ({exitTicket.brokerId})
          </div>
          <div className="font-mono">
            SELL {exitTicket.quantity} {exitTicket.tradingSymbol} @ ₹{exitTicket.limitPrice}
          </div>
          {exitTicket.rejectionReason && (
            <p className="text-red-400">{exitTicket.rejectionReason}</p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void confirmLiveExit()}
              disabled={Boolean(exitTicket.rejectionReason)}
              className="rounded border border-red-500/40 bg-red-500/20 px-3 py-1.5 font-semibold text-red-200 disabled:opacity-40"
            >
              Confirm Live Exit
            </button>
            <button
              type="button"
              onClick={() => setExitTicket(null)}
              className="rounded border border-[var(--border-subtle)] px-3 py-1.5"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <Panel title={mode === 'PAPER_TRADING' ? 'Paper Open Positions' : 'Live Broker Open Positions'}>
        {positions.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">No open positions in this ledger.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th scope="col" className="py-2 pr-3">Contract</th>
                  <th scope="col" className="py-2 pr-3">Broker</th>
                  <th scope="col" className="py-2 pr-3">Qty</th>
                  <th scope="col" className="py-2 pr-3">Avg</th>
                  <th scope="col" className="py-2 pr-3">CMP</th>
                  <th scope="col" className="py-2 pr-3">SL / Status</th>
                  <th scope="col" className="py-2 pr-3">Unrealized P&amp;L</th>
                  <th scope="col" className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {positions.map((p) => (
                  <tr key={p.positionId}>
                    <td className="py-2 pr-3 font-mono font-semibold">{p.tradingSymbol}</td>
                    <td className="py-2 pr-3 uppercase text-[11px]">{p.brokerId}</td>
                    <td className="py-2 pr-3">{p.remainingQuantity}</td>
                    <td className="py-2 pr-3">₹{p.averageEntryPrice}</td>
                    <td className="py-2 pr-3">₹{p.currentMarketPrice}</td>
                    <td className="py-2 pr-3">
                      <div>₹{p.stopLoss ?? '—'}</div>
                      <div className="text-[10px] text-[var(--text-secondary)]">{p.stopLossStatus}</div>
                    </td>
                    <td
                      className={`py-2 pr-3 font-semibold ${
                        p.unrealizedPnlInr >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      ₹{p.unrealizedPnlInr.toFixed(2)}
                    </td>
                    <td className="py-2 flex flex-wrap gap-1.5">
                      {p.executionMode === 'PAPER_TRADING' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void runPaperAction('MOVE_SL_BREAKEVEN', p.positionId)}
                            className="rounded border border-cyan-500/40 px-2 py-1 text-[11px] text-cyan-300"
                          >
                            SL to BE
                          </button>
                          <button
                            type="button"
                            onClick={() => void applyTrailingStop(p)}
                            disabled={capabilities[p.brokerId]?.supportsTrailingStop === false}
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
                            onClick={() => void runPaperAction('PARTIAL_EXIT', p.positionId)}
                            className="rounded border border-amber-500/40 px-2 py-1 text-[11px] text-amber-300"
                          >
                            Partial Exit
                          </button>
                          <button
                            type="button"
                            onClick={() => void runPaperAction('COMPLETE_EXIT', p.positionId)}
                            className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                          >
                            Exit All
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void previewLiveExit(p, true)}
                            className="rounded border border-amber-500/40 px-2 py-1 text-[11px] text-amber-300"
                          >
                            Preview Partial Exit
                          </button>
                          <button
                            type="button"
                            onClick={() => void previewLiveExit(p, false)}
                            className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                          >
                            Preview Full Exit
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
