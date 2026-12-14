'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BrokerAccountSummary,
  BrokerId,
  Candle,
  ChartOverlayLevel,
  ExecutionMode,
  IndexSymbol,
  OptionChainSnapshot,
  OptionContractQuote,
  OrderProductType,
  OrderTicket,
  OrderType,
  PositionSizingResult,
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
  const [brokers, setBrokers] = useState<BrokerAccountSummary[]>([]);
  const [selectedBrokerId, setSelectedBrokerId] = useState<BrokerId>('groww');
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('PAPER_TRADING');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('LIMIT');
  const [productType, setProductType] = useState<OrderProductType>('NRML');
  const [lots, setLots] = useState(1);
  const [allocatedCapital, setAllocatedCapital] = useState('25000');
  const [limitPriceInput, setLimitPriceInput] = useState('');
  const [triggerPriceInput, setTriggerPriceInput] = useState('');
  const [stopLossInput, setStopLossInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [brokerFunds, setBrokerFunds] = useState<{
    availableFundsInr: number | null;
    connected: boolean;
    isSimulated: boolean;
  } | null>(null);
  const [previewTicket, setPreviewTicket] = useState<OrderTicket | null>(null);
  const [previewSizing, setPreviewSizing] = useState<PositionSizingResult | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  const loadBrokerContext = useCallback(async (brokerOverride?: BrokerId) => {
    const bRes = await fetch('/api/brokers/status', { cache: 'no-store' });
    let active: BrokerId = brokerOverride ?? 'groww';
    if (bRes.ok) {
      const b = await bRes.json();
      setBrokers(b.brokers ?? []);
      if (!brokerOverride && b.activeExecutionBroker) {
        active = b.activeExecutionBroker;
        setSelectedBrokerId(active);
      }
    }
    const fRes = await fetch(`/api/brokers/funds?brokerId=${encodeURIComponent(active)}`, {
      cache: 'no-store',
    });
    if (fRes.ok) {
      const f = await fRes.json();
      setBrokerFunds({
        availableFundsInr: f.availableFundsInr ?? null,
        connected: Boolean(f.connected),
        isSimulated: Boolean(f.isSimulated),
      });
    }
  }, []);

  const loadMarketData = useCallback(async () => {
    setDataError(null);
    const [cRes, ocRes, aRes] = await Promise.all([
      fetch(`/api/market/candles?index=${encodeURIComponent(index)}&timeframe=${timeframe}`, {
        cache: 'no-store',
      }),
      fetch(`/api/market/option-chain?index=${encodeURIComponent(index)}`, {
        cache: 'no-store',
      }),
      fetch('/api/strategy/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ index, timeframe }),
      }),
    ]);
    const cData = await cRes.json().catch(() => ({}));
    const ocData = await ocRes.json().catch(() => ({}));
    const aData = await aRes.json().catch(() => ({}));
    setCandles(Array.isArray(cData.candles) ? cData.candles : []);
    setChartIndicators(cData.indicators ?? null);
    if (ocRes.ok && Array.isArray(ocData?.rows)) {
      setChain(ocData);
      const atmRow = ocData.rows.find((r: { strike: number }) => r.strike === ocData.atmStrike);
      const initial = atmRow?.ce ?? null;
      setSelectedContract(initial);
      if (initial) {
        setLimitPriceInput(String(initial.ltp));
        setStopLossInput(String(Number((initial.ltp * 0.8).toFixed(2))));
        setTargetInput(String(Number((initial.ltp * 1.3).toFixed(2))));
      }
    } else {
      setChain(null);
      setSelectedContract(null);
      setDataError(
        ocData?.error ??
          cData?.error ??
          'Indian F&O option chain DATA_UNAVAILABLE (verify Groww or Angel One broker connection).',
      );
    }
    setSignal(aData.signal ?? null);
  }, [index, timeframe]);

  useEffect(() => {
    setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
    void loadMarketData();
    void loadBrokerContext();

    const handleResume = () => {
      const offline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
      setIsOffline(offline);
      if (!offline && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
        void loadMarketData();
        void loadBrokerContext();
      }
    };
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleResume);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('online', handleResume);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [loadMarketData, loadBrokerContext]);

  const handleSelectContract = (c: OptionContractQuote | null) => {
    setSelectedContract(c);
    setPreviewTicket(null);
    setPreviewSizing(null);
    if (c) {
      setLimitPriceInput(String(c.ltp));
      setStopLossInput(String(Number((c.ltp * 0.8).toFixed(2))));
      setTargetInput(String(Number((c.ltp * 1.3).toFixed(2))));
    }
  };

  const handlePreviewOrder = async () => {
    if (!selectedContract || isOffline) return;
    setFeedback(null);
    const parsedLimit = Number(limitPriceInput);
    const parsedTrigger = Number(triggerPriceInput);
    const parsedSl = Number(stopLossInput);
    const parsedTarget = Number(targetInput);
    const parsedAlloc = Number(allocatedCapital);

    const res = await fetch('/api/orders/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: `idem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        brokerId: selectedBrokerId,
        executionMode,
        side,
        index,
        exchange: selectedContract.exchange,
        tradingSymbol: selectedContract.tradingSymbol,
        instrumentToken: selectedContract.instrumentToken,
        strike: selectedContract.strike,
        expiry: selectedContract.expiry,
        optionType: selectedContract.optionType,
        lots,
        orderType,
        productType,
        validity: 'DAY',
        limitPrice:
          orderType === 'MARKET' || orderType === 'SL-M'
            ? null
            : Number.isFinite(parsedLimit) && parsedLimit > 0
              ? parsedLimit
              : selectedContract.ltp,
        triggerPrice:
          (orderType === 'SL' || orderType === 'SL-M') &&
          Number.isFinite(parsedTrigger) &&
          parsedTrigger > 0
            ? parsedTrigger
            : undefined,
        stopLoss: Number.isFinite(parsedSl) && parsedSl >= 0 ? parsedSl : undefined,
        target1: Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : undefined,
        allocatedCapitalInr:
          Number.isFinite(parsedAlloc) && parsedAlloc > 0 ? parsedAlloc : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(typeof data.error === 'string' ? data.error : 'Order preview blocked.');
      return;
    }
    setPreviewTicket(data.ticket);
    setPreviewSizing(data.sizing ?? null);
  };

  const handleConfirmOrder = async () => {
    if (!previewTicket || isOffline) return;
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
      setFeedback(typeof data.error === 'string' ? data.error : 'Order confirmation rejected.');
      return;
    }
    const o = data.order as OrderTicket;
    setFeedback(
      `${o.status}: ${o.side} ${o.quantity} ${o.tradingSymbol}${
        o.brokerOrderId ? ` · Broker ID: ${o.brokerOrderId}` : ''
      }${o.averageFillPrice ? ` @ ₹${o.averageFillPrice}` : ''}`,
    );
    setPreviewTicket(null);
    setPreviewSizing(null);
    void loadBrokerContext(selectedBrokerId);
  };

  return (
    <div className="space-y-4">
      {isOffline && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/15 p-3 text-xs font-semibold text-red-200">
          OFFLINE — Network unavailable. Order preview and BUY/SELL submission are blocked (no offline trade queueing).
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">LI Execution Terminal</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Verified Indian F&amp;O contract selection, live broker capital &amp; charge-boundary sizing, and explicit confirmation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          subtitle="Explicit confirmation · Never auto-submits"
          right={signal && <SignalBadge state={signal.state} />}
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Execution Broker</span>
                <select
                  aria-label="Execution Broker"
                  value={selectedBrokerId}
                  onChange={(e) => {
                    const bId = e.target.value as BrokerId;
                    setSelectedBrokerId(bId);
                    setPreviewTicket(null);
                    void loadBrokerContext(bId);
                  }}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2 text-xs"
                >
                  {brokers.map((b) => (
                    <option key={b.brokerId} value={b.brokerId}>
                      {b.displayName} ({b.status})
                    </option>
                  ))}
                  {brokers.length === 0 && (
                    <>
                      <option value="groww">Groww Trading API</option>
                      <option value="angel_one">Angel One SmartAPI</option>
                    </>
                  )}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Execution Mode</span>
                <select
                  aria-label="Execution Mode"
                  value={executionMode}
                  onChange={(e) => {
                    setExecutionMode(e.target.value as ExecutionMode);
                    setPreviewTicket(null);
                  }}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2 text-xs"
                >
                  <option value="PAPER_TRADING">PAPER_TRADING (Simulated)</option>
                  <option value="CONFIRMED_LIVE">CONFIRMED_LIVE (Real Broker)</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between rounded bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 text-[11px]">
              <span className="text-[var(--text-secondary)]">Broker Available Capital</span>
              <span className="font-mono font-semibold">
                {brokerFunds?.availableFundsInr !== null && brokerFunds?.availableFundsInr !== undefined
                  ? `₹${brokerFunds.availableFundsInr.toLocaleString('en-IN')}${
                      brokerFunds.isSimulated ? ' (Paper)' : ''
                    }`
                  : 'NOT_CONNECTED'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['BUY', 'SELL'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSide(s);
                    setPreviewTicket(null);
                  }}
                  className={`rounded-lg border py-2 font-bold ${
                    side === s
                      ? s === 'BUY'
                        ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                        : 'border-red-500/50 bg-red-500/20 text-red-300'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {s} {s === 'SELL' ? '(Exit Long Only)' : '(Entry)'}
                </button>
              ))}
            </div>

            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Verified Contract (CE / PE)</span>
              <select
                value={selectedContract?.tradingSymbol ?? ''}
                onChange={(e) => {
                  const found = chain?.rows
                    .flatMap((r) => [r.ce, r.pe])
                    .find((c) => c?.tradingSymbol === e.target.value);
                  handleSelectContract(found ?? null);
                }}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 font-mono text-xs"
              >
                {chain?.rows
                  .flatMap((r) => [r.ce, r.pe])
                  .filter(Boolean)
                  .map((c) => (
                    <option key={c!.tradingSymbol} value={c!.tradingSymbol}>
                      {c!.tradingSymbol} • ₹{c!.ltp} • Lot {c!.lotSize}
                    </option>
                  ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Order Type</span>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as OrderType)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2 text-xs"
                >
                  <option value="LIMIT">LIMIT</option>
                  <option value="MARKET">MARKET</option>
                  <option value="SL">SL</option>
                  <option value="SL-M">SL-M</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Product</span>
                <select
                  value={productType}
                  onChange={(e) => setProductType(e.target.value as OrderProductType)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2 text-xs"
                >
                  <option value={selectedBrokerId === 'angel_one' ? 'CARRYFORWARD' : 'NRML'}>
                    NRML / Carry
                  </option>
                  <option value="MIS">MIS (Intraday)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Lots</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={lots}
                  onChange={(e) => setLots(Math.max(1, Number(e.target.value)))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2 font-mono text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Allocated Capital (₹)</span>
                <input
                  type="number"
                  min={1000}
                  value={allocatedCapital}
                  onChange={(e) => setAllocatedCapital(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">
                  {orderType === 'MARKET' || orderType === 'SL-M' ? 'Ref LTP (₹)' : 'Limit Price (₹)'}
                </span>
                <input
                  type="number"
                  step="0.05"
                  value={limitPriceInput}
                  disabled={orderType === 'MARKET' || orderType === 'SL-M'}
                  onChange={(e) => setLimitPriceInput(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-50"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Stop-Loss (₹)</span>
                <input
                  type="number"
                  step="0.05"
                  value={stopLossInput}
                  onChange={(e) => setStopLossInput(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">
                  {orderType === 'SL' || orderType === 'SL-M' ? 'Trigger Price (₹)' : 'Target 1 (₹)'}
                </span>
                <input
                  type="number"
                  step="0.05"
                  value={orderType === 'SL' || orderType === 'SL-M' ? triggerPriceInput : targetInput}
                  onChange={(e) =>
                    orderType === 'SL' || orderType === 'SL-M'
                      ? setTriggerPriceInput(e.target.value)
                      : setTargetInput(e.target.value)
                  }
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
            </div>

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
              onClick={() => void handlePreviewOrder()}
              disabled={!selectedContract || isOffline}
              className="w-full rounded-lg bg-cyan-500/20 border border-cyan-500/40 py-2 font-semibold text-cyan-300 hover:bg-cyan-500/30 disabled:opacity-50"
            >
              Preview Order Ticket
            </button>

            {previewTicket && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <p className="font-semibold text-amber-300">
                  Explicit Confirmation ({previewTicket.brokerId} · {previewTicket.executionMode})
                </p>
                <p className="font-mono text-[11px]">
                  {previewTicket.side} {previewTicket.quantity} {previewTicket.tradingSymbol} (
                  {previewTicket.orderType}/{previewTicket.productType}) @{' '}
                  {previewTicket.limitPrice ? `₹${previewTicket.limitPrice}` : 'MKT'} | SL ₹
                  {previewTicket.stopLoss}
                </p>
                {previewSizing && (
                  <div className="grid grid-cols-2 gap-1 text-[10px] text-[var(--text-secondary)] tabular-nums">
                    <div>Est. Charges: ₹{(previewSizing.estimatedBrokerageInr + previewSizing.estimatedTaxesAndChargesInr).toFixed(2)}</div>
                    <div>Est. Slippage: ₹{previewSizing.estimatedSlippageInr.toFixed(2)}</div>
                    <div>Max Loss @ SL: ₹{previewSizing.potentialLossAtStopInr.toFixed(0)}</div>
                    <div>Est. Target Profit: ₹{previewSizing.conditionalTargetProfitInr.toFixed(0)}</div>
                    <div className="col-span-2 text-amber-200/80">{previewSizing.stopLossDisclosure}</div>
                  </div>
                )}
                <div className="text-[11px] space-y-0.5 text-[var(--text-secondary)]">
                  <div>Broker Connected: {previewTicket.checks.brokerConnected ? 'YES' : 'NO'}</div>
                  <div>Risk Approved: {previewTicket.checks.riskApproved ? 'YES' : 'NO'}</div>
                  <div>Quote Fresh: {previewTicket.checks.quoteFresh ? 'YES' : 'NO'}</div>
                  <div>Live Kill Switch Allows: {previewTicket.checks.liveKillSwitchAllows ? 'YES' : 'LOCKED'}</div>
                </div>
                {previewTicket.rejectionReason && (
                  <p className="text-red-400 text-[11px]">{previewTicket.rejectionReason}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmOrder()}
                    disabled={Boolean(previewTicket.rejectionReason) || isOffline}
                    className="flex-1 rounded bg-emerald-500/20 border border-emerald-500/40 py-1.5 font-semibold text-emerald-300 disabled:opacity-40"
                  >
                    Confirm &amp; Submit {previewTicket.side}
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
