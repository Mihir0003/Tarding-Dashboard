'use client';

import React, { useEffect, useState } from 'react';
import {
  Candle,
  ChartOverlayLevel,
  IndexSymbol,
  OptionChainSnapshot,
  OptionContractQuote,
  OrderTicket,
  Timeframe,
  TradingSignal,
} from '@liquidity-intelligence/shared-types';
import { CandlestickChart } from '@/components/CandlestickChart';
import { FreshnessBadge, Panel, SignalBadge } from '@/components/StatusBadges';

export default function TradingTerminalPage() {
  const [index, setIndex] = useState<IndexSymbol>('NIFTY 50');
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartIndicators, setChartIndicators] = useState<{
    ema9: (number | null)[];
    ema21: (number | null)[];
    ema50: (number | null)[];
    vwap: (number | null)[];
    vwapAvailable: boolean;
    overlays: ChartOverlayLevel[];
  } | null>(null);
  const [chain, setChain] = useState<OptionChainSnapshot | null>(null);
  const [signal, setSignal] = useState<TradingSignal | null>(null);
  const [selectedContract, setSelectedContract] = useState<OptionContractQuote | null>(null);
  const [lots, setLots] = useState(1);
  const [previewTicket, setPreviewTicket] = useState<OrderTicket | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    setDataError(null);
    Promise.all([
      fetch(`/api/market/candles?index=${encodeURIComponent(index)}&timeframe=${timeframe}`),
      fetch(`/api/market/option-chain?index=${encodeURIComponent(index)}`),
      fetch('/api/strategy/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ index, timeframe }),
      }),
    ]).then(async ([cRes, ocRes, aRes]) => {
      const cData = await cRes.json().catch(() => ({}));
      const ocData = await ocRes.json().catch(() => ({}));
      const aData = await aRes.json().catch(() => ({}));
      setCandles(Array.isArray(cData.candles) ? cData.candles : []);
      setChartIndicators(cData.indicators ?? null);
      if (ocRes.ok && Array.isArray(ocData?.rows)) {
        setChain(ocData);
        const atmRow = ocData.rows.find((r: { strike: number }) => r.strike === ocData.atmStrike);
        setSelectedContract(atmRow?.ce ?? null);
      } else {
        setChain(null);
        setSelectedContract(null);
        setDataError(ocData?.error ?? cData?.error ?? 'Indian F&O feed DATA_UNAVAILABLE (broker credentials required).');
      }
      setSignal(aData.signal ?? null);
    });
  }, [index, timeframe]);

  const handlePreviewOrder = async () => {
    if (!selectedContract) return;
    setFeedback(null);
    const res = await fetch('/api/orders/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: `idem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        side: 'BUY',
        index,
        exchange: selectedContract.exchange,
        tradingSymbol: selectedContract.tradingSymbol,
        instrumentToken: selectedContract.instrumentToken,
        strike: selectedContract.strike,
        expiry: selectedContract.expiry,
        optionType: selectedContract.optionType,
        lots,
        orderType: 'LIMIT',
        limitPrice: selectedContract.ltp,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(data.error ?? 'Preview failed.');
      return;
    }
    setPreviewTicket(data.ticket);
  };

  const handleConfirmOrder = async () => {
    if (!previewTicket) return;
    const res = await fetch('/api/orders/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: previewTicket.orderId,
        approvalHash: previewTicket.approvalHash,
        explicitConfirm: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(data.error ?? 'Order confirmation failed.');
      return;
    }
    setFeedback(`Order ${data.order.status}: ${data.order.quantity} ${data.order.tradingSymbol} @ ₹${data.order.averageFillPrice}`);
    setPreviewTicket(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Trading Terminal</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Multi-timeframe chart analysis, verified option contract selection, and explicit-confirmation order tickets.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['NIFTY 50', 'SENSEX'] as IndexSymbol[]).map((idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setIndex(idx)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                index === idx
                  ? 'border-cyan-500/40 bg-cyan-500/20 text-cyan-300'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {idx}
            </button>
          ))}
          <select
            aria-label="Chart timeframe"
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value as Timeframe)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs"
          >
            {['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'].map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title={`${index} (${timeframe})`}
          right={
            chain ? (
              <FreshnessBadge freshness={chain.freshness} isSimulated={chain.isSimulated} />
            ) : (
              <FreshnessBadge freshness="DATA_UNAVAILABLE" />
            )
          }
        >
          {dataError && (
            <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              {dataError}
            </div>
          )}
          <CandlestickChart
            candles={candles}
            indicators={chartIndicators ?? undefined}
            overlays={chartIndicators?.overlays ?? []}
            visibility={{
              ema9: true,
              ema21: true,
              ema50: true,
              vwap: true,
              levels: true,
              sweepsCisd: true,
              blocksFvg: true,
            }}
            entryLevel={signal?.entryZone?.max ?? null}
            stopLevel={signal?.stopLoss ?? null}
            targetLevel={signal?.target1 ?? null}
            height={480}
          />
        </Panel>

        <Panel
          title="Order Ticket & Safety Gate"
          subtitle="Explicit confirmation required"
          right={signal && <SignalBadge state={signal.state} />}
        >
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Verified Contract</span>
              <select
                value={selectedContract?.tradingSymbol ?? ''}
                onChange={(e) => {
                  const found = chain?.rows
                    .flatMap((r) => [r.ce, r.pe])
                    .find((c) => c?.tradingSymbol === e.target.value);
                  setSelectedContract(found ?? null);
                }}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono text-xs"
              >
                {chain?.rows.flatMap((r) => [r.ce, r.pe]).filter(Boolean).map((c) => (
                  <option key={c!.tradingSymbol} value={c!.tradingSymbol}>
                    {c!.tradingSymbol} • LTP ₹{c!.ltp} • Lot {c!.lotSize}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Lots</span>
              <input
                type="number"
                min={1}
                max={20}
                value={lots}
                onChange={(e) => setLots(Math.max(1, Number(e.target.value)))}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono text-xs"
              />
            </label>

            {selectedContract && (
              <div className="terminal-panel-elevated rounded-lg p-2.5 space-y-1 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Quantity</span>
                  <span className="font-mono">{lots * selectedContract.lotSize}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Est. Premium Required</span>
                  <span className="font-mono">
                    ₹{(lots * selectedContract.lotSize * selectedContract.ltp).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Bid / Ask</span>
                  <span className="font-mono">
                    ₹{selectedContract.bid} / ₹{selectedContract.ask}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handlePreviewOrder}
              disabled={!selectedContract}
              className="w-full rounded-lg bg-cyan-500/20 border border-cyan-500/40 py-2 font-semibold text-cyan-300 hover:bg-cyan-500/30 disabled:opacity-50"
            >
              Preview Order Ticket
            </button>

            {previewTicket && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <p className="font-semibold text-amber-300">
                  Awaiting Explicit Confirmation ({previewTicket.executionMode})
                </p>
                <p className="font-mono text-[11px]">
                  {previewTicket.side} {previewTicket.quantity} {previewTicket.tradingSymbol} @ ₹
                  {previewTicket.limitPrice} | SL ₹{previewTicket.stopLoss}
                </p>
                <div className="text-[11px] space-y-0.5 text-[var(--text-secondary)]">
                  <div>Risk Approved: {previewTicket.checks.riskApproved ? 'YES' : 'NO'}</div>
                  <div>Quote Fresh: {previewTicket.checks.quoteFresh ? 'YES' : 'NO'}</div>
                  <div>Live Kill Switch Allows: {previewTicket.checks.liveKillSwitchAllows ? 'YES' : 'NO'}</div>
                </div>
                {previewTicket.rejectionReason && (
                  <p className="text-red-400 text-[11px]">{previewTicket.rejectionReason}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmOrder}
                    disabled={Boolean(previewTicket.rejectionReason)}
                    className="flex-1 rounded bg-emerald-500/20 border border-emerald-500/40 py-1.5 font-semibold text-emerald-300 disabled:opacity-40"
                  >
                    Confirm & Submit
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTicket(null)}
                    className="rounded border border-[var(--border-subtle)] px-3 py-1.5"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            {feedback && (
              <p className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-2.5 text-cyan-200">
                {feedback}
              </p>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
