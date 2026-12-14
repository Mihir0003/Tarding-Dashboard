'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BrokerAccountSummary,
  Candle,
  GlobalMarketItem,
  IndexSymbol,
  MarketQuote,
  OrderTicket,
  PositionRecord,
  StrategyMode,
  Timeframe,
  TradingSignal,
} from '@liquidity-intelligence/shared-types';
import { CandlestickChart, OverlayVisibility } from '@/components/CandlestickChart';
import {
  DirectionBadge,
  FreshnessBadge,
  LoadingSkeleton,
  Panel,
  SignalBadge,
} from '@/components/StatusBadges';

const TIMEFRAMES: Timeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

export default function DashboardPage() {
  const [selectedIndex, setSelectedIndex] = useState<IndexSymbol>('NIFTY 50');
  const [scanBoth, setScanBoth] = useState(false);
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [strategyMode, setStrategyMode] = useState<StrategyMode>('hybrid');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [indicators, setIndicators] = useState<{
    ema9: (number | null)[];
    ema21: (number | null)[];
    ema50: (number | null)[];
    vwap: (number | null)[];
    vwapAvailable: boolean;
    overlays: never[];
  } | null>(null);
  const [quotes, setQuotes] = useState<MarketQuote[]>([]);
  const [globalItems, setGlobalItems] = useState<GlobalMarketItem[]>([]);
  const [signals, setSignals] = useState<TradingSignal[]>([]);
  const [brokers, setBrokers] = useState<BrokerAccountSummary[]>([]);
  const [activeBroker, setActiveBroker] = useState<string>('mock');
  const [funds, setFunds] = useState<{ availableFundsInr: number; allocatedTradingCapitalInr: number } | null>(null);
  const [positions, setPositions] = useState<PositionRecord[]>([]);
  const [orders, setOrders] = useState<OrderTicket[]>([]);
  const [streamStatus, setStreamStatus] = useState<string>('IDLE');
  const [healthOk, setHealthOk] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [overlaysVisible, setOverlaysVisible] = useState<OverlayVisibility>({
    ema9: true,
    ema21: true,
    ema50: false,
    vwap: true,
    levels: true,
    sweepsCisd: true,
    blocksFvg: true,
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, cRes, sRes, bRes, fRes, pRes, oRes, stRes, hRes] = await Promise.all([
        fetch(`/api/market/quote?index=BOTH&global=true`),
        fetch(`/api/market/candles?index=${encodeURIComponent(selectedIndex)}&timeframe=${timeframe}`),
        fetch(
          `/api/strategy/signals?index=${scanBoth ? 'BOTH' : encodeURIComponent(selectedIndex)}&timeframe=${timeframe}&strategyMode=${strategyMode}`,
        ),
        fetch('/api/brokers/status'),
        fetch('/api/brokers/funds'),
        fetch('/api/brokers/positions'),
        fetch('/api/orders/status'),
        fetch('/api/stream/status'),
        fetch('/api/health'),
      ]);

      if (qRes.ok) {
        const qData = await qRes.json();
        setQuotes(qData.quotes ?? []);
        setGlobalItems(qData.globalIntelligence ?? []);
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        setCandles(cData.candles ?? []);
        setIndicators(cData.indicators ?? null);
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        setSignals(sData.signals ?? []);
      }
      if (bRes.ok) {
        const bData = await bRes.json();
        setBrokers(bData.brokers ?? []);
        setActiveBroker(bData.activeExecutionBroker ?? 'mock');
      }
      if (fRes.ok) setFunds(await fRes.json());
      if (pRes.ok) {
        const pData = await pRes.json();
        setPositions(pData.positions ?? []);
      }
      if (oRes.ok) {
        const oData = await oRes.json();
        setOrders(oData.orders ?? []);
      }
      if (stRes.ok) {
        const stData = await stRes.json();
        setStreamStatus(stData.streamState ?? 'IDLE');
      }
      if (hRes.ok) {
        const hData = await hRes.json();
        setHealthOk(hData.status === 'OK');
      }
    } finally {
      setLoading(false);
    }
  }, [selectedIndex, scanBoth, timeframe, strategyMode]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const activeQuote = quotes.find((q) => q.symbol === selectedIndex) ?? quotes[0];
  const primarySignal = signals[0];
  const vixItem = globalItems.find((g) => g.id === 'indiavix');
  const totalUnrealized = positions.reduce((s, p) => s + p.unrealizedPnlInr, 0);
  const totalRealized = positions.reduce((s, p) => s + p.realizedPnlInr, 0);

  return (
    <div className="space-y-4">
      {/* Top Control Strip */}
      <div className="terminal-panel rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] p-0.5">
            {(['NIFTY 50', 'SENSEX'] as IndexSymbol[]).map((idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setSelectedIndex(idx);
                  setScanBoth(false);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedIndex === idx && !scanBoth
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {idx}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setScanBoth((s) => !s)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                scanBoth
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Scan Both
            </button>
          </div>

          <select
            aria-label="Strategy mode"
            value={strategyMode}
            onChange={(e) => setStrategyMode(e.target.value as StrategyMode)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="hybrid">Hybrid Strategy</option>
            <option value="technical_combined">Combined Technical</option>
            <option value="youtube_stream">YouTube Stream Strategy</option>
            <option value="technical_liquidity_hunter">Liquidity Hunter (Pine Guarded)</option>
            <option value="technical_htf_cisd">HTF Sweep CISD (Pine Guarded)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">Active Broker:</span>
          <select
            aria-label="Active execution broker"
            value={activeBroker}
            onChange={(e) => {
              const next = e.target.value;
              fetch('/api/brokers/connect', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ brokerId: next, setAsActiveExecution: true }),
              }).then(() => loadDashboard());
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            {brokers.map((b) => (
              <option key={b.brokerId} value={b.brokerId}>
                {b.displayName} ({b.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Panel
          title={activeQuote?.symbol ?? selectedIndex}
          subtitle={`${activeQuote?.sourceLabel ?? 'Demo Feed'}`}
          right={
            activeQuote && (
              <FreshnessBadge
                freshness={activeQuote.freshness}
                isSimulated={activeQuote.isSimulated}
              />
            )
          }
        >
          {activeQuote ? (
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-bold tabular-nums">
                  {activeQuote.ltp.toLocaleString('en-IN')}
                </span>
                <span
                  className={`text-sm font-semibold tabular-nums ${
                    activeQuote.change >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {activeQuote.change >= 0 ? '+' : ''}
                  {activeQuote.change} ({activeQuote.changePct}%)
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
                <span>O: {activeQuote.open}</span>
                <span>H: {activeQuote.high}</span>
                <span>L: {activeQuote.low}</span>
                <span>C: {activeQuote.close}</span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)]">
                Updated: {activeQuote.timestampUtc.slice(11, 19)} UTC
              </p>
            </div>
          ) : (
            <LoadingSkeleton rows={2} />
          )}
        </Panel>

        <Panel
          title="Market Bias & India VIX"
          subtitle="Closed-candle structure"
          right={primarySignal && <DirectionBadge direction={primarySignal.marketDirection} />}
        >
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">HTF Bias (1h)</span>
              {primarySignal ? (
                <DirectionBadge direction={primarySignal.higherTimeframeBias} />
              ) : (
                <span>—</span>
              )}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">India VIX</span>
              <span className="font-mono font-semibold text-cyan-300">
                {vixItem?.value ?? '13.65'} ({vixItem?.change ?? 'DEMO'})
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Stream Monitor</span>
              <span className="font-semibold text-amber-400">{streamStatus}</span>
            </div>
          </div>
        </Panel>

        <Panel title="Capital & Daily P&L" subtitle="Isolated paper/broker ledger">
          <div className="space-y-1.5 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Available Funds</span>
              <span className="font-semibold">
                ₹{(funds?.availableFundsInr ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Unrealized P&L</span>
              <span
                className={`font-semibold ${
                  totalUnrealized >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                ₹{totalUnrealized.toFixed(2)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Realized P&L</span>
              <span
                className={`font-semibold ${
                  totalRealized >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                ₹{totalRealized.toFixed(2)}
              </span>
            </div>
          </div>
        </Panel>

        <Panel
          title="Current Signal"
          subtitle="Rule-based confluence"
          right={primarySignal && <SignalBadge state={primarySignal.state} />}
        >
          {primarySignal ? (
            <div className="space-y-1.5 text-xs">
              <p className="line-clamp-2 text-[var(--text-secondary)]">
                {primarySignal.entryCondition}
              </p>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[var(--text-muted)]">Confluence Score</span>
                <span className="font-mono font-bold text-cyan-400">
                  {primarySignal.confluenceScore.score}/100
                </span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)]">
                Rule-based score only, not win probability.
              </p>
            </div>
          ) : (
            <LoadingSkeleton rows={2} />
          )}
        </Panel>
      </div>

      {/* Main Chart + Signal Detail */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title={`${selectedIndex} • ${timeframe} Chart`}
          subtitle="TradingView Lightweight Charts"
          right={
            <div className="flex flex-wrap items-center gap-1">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded px-2 py-1 text-[11px] font-mono font-semibold ${
                    timeframe === tf
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-[var(--text-secondary)] hover:bg-slate-500/10'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          }
        >
          <div className="mb-2 flex flex-wrap gap-2 text-[11px]">
            {(
              [
                ['ema9', 'EMA 9'],
                ['ema21', 'EMA 21'],
                ['ema50', 'EMA 50'],
                ['vwap', 'VWAP'],
                ['levels', 'Pivots / PDH-PDL / ORB'],
                ['sweepsCisd', 'Sweeps / CISD'],
                ['blocksFvg', 'OB / Breaker / FVG / IFVG'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(overlaysVisible[key])}
                  onChange={(e) =>
                    setOverlaysVisible((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                  className="accent-cyan-400"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          {loading && candles.length === 0 ? (
            <LoadingSkeleton rows={6} />
          ) : (
            <CandlestickChart
              candles={candles}
              indicators={indicators ?? undefined}
              overlays={indicators?.overlays ?? []}
              visibility={overlaysVisible}
              entryLevel={primarySignal?.entryZone ? primarySignal.entryZone.max : null}
              stopLevel={primarySignal?.stopLoss ?? null}
              targetLevel={primarySignal?.target1 ?? null}
              height={420}
            />
          )}
        </Panel>

        <Panel
          title="Signal & Strategy Scan"
          subtitle={scanBoth ? 'NIFTY 50 + SENSEX' : selectedIndex}
          right={
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                healthOk ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
              }`}
            >
              System {healthOk ? 'Healthy' : 'Degraded'}
            </span>
          }
        >
          <div className="space-y-3">
            {signals.map((sig) => (
              <div
                key={sig.signalId}
                className="terminal-panel-elevated rounded-lg p-3 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold">{sig.index}</span>
                    <span className="rounded bg-slate-500/15 px-1.5 py-0.5 text-[10px] font-semibold">
                      {sig.sentimentLabel}
                    </span>
                    <DirectionBadge direction={sig.marketDirection} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <FreshnessBadge freshness={sig.dataFreshness} isSimulated={sig.dataFreshness === 'DEMO'} />
                    <SignalBadge state={sig.state} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>TF: <strong className="text-[var(--text-primary)]">{sig.signalTimeframe}</strong> | HTF: <strong className="text-[var(--text-primary)]">{sig.higherTimeframe} ({sig.higherTimeframeBias})</strong></span>
                  <span>Lifecycle: <strong className="text-cyan-300">{sig.entryLifecycleState}</strong></span>
                </div>

                <p className="text-[11px] text-[var(--text-primary)]">{sig.entryCondition}</p>

                <div className="grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                  <div>
                    <span className="block text-[var(--text-muted)]">SL</span>
                    <span className="text-red-400">{sig.stopLoss ?? '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[var(--text-muted)]">T1</span>
                    <span className="text-emerald-400">{sig.target1 ?? '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[var(--text-muted)]">T2</span>
                    <span className="text-emerald-400">{sig.target2 ?? '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[var(--text-muted)]">T3</span>
                    <span className="text-emerald-400">{sig.target3 ?? '—'}</span>
                  </div>
                </div>

                {sig.optionCandidate && (
                  <div className="rounded border border-cyan-500/25 bg-cyan-500/5 p-2 space-y-1 text-[11px] tabular-nums">
                    <div className="flex items-center justify-between font-semibold">
                      <span className="font-mono text-cyan-300">
                        {sig.optionCandidate.tradingSymbol} ({sig.optionCandidate.optionType})
                      </span>
                      <span>
                        {sig.optionCandidate.permissibleLots} lot(s) ({sig.optionCandidate.quantity} qty)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[var(--text-secondary)]">
                      <span>LTP: ₹{sig.optionCandidate.ltp}</span>
                      <span>Capital: ₹{sig.optionCandidate.requiredPremiumInr}</span>
                      <span>Est. Charges: ₹{sig.optionCandidate.estimatedChargesInr}</span>
                      <span>R:R: {sig.optionCandidate.riskRewardRatio}</span>
                      <span className="text-red-400">Loss @ SL: ₹{sig.optionCandidate.potentialLossAtStopInr}</span>
                      <span className="text-emerald-400">Cond. Profit: ₹{sig.optionCandidate.conditionalTargetProfitInr}</span>
                    </div>
                  </div>
                )}

                <div className="text-[11px] text-[var(--text-secondary)] space-y-1">
                  <p><strong>Holding:</strong> {sig.conditionalHoldingGuidance}</p>
                  <p><strong>Invalidation:</strong> {sig.invalidationConditions.join(' • ')}</p>
                </div>

                {sig.pineSourceStatus === 'PENDING_PINE_SOURCE' && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                    Original Pine Script source files missing (`strategies/pine/`). Using verified baseline & risk checks only.
                  </p>
                )}
                {sig.supportingEvidence.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-emerald-300/90 space-y-0.5">
                    {sig.supportingEvidence.slice(0, 3).map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                )}
                {sig.conflictingEvidence.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-amber-300/90 space-y-0.5">
                    {sig.conflictingEvidence.slice(0, 2).map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}

            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href="/terminal"
                className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/30"
              >
                Open Terminal
              </Link>
              <Link
                href="/option-chain"
                className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold hover:bg-slate-500/10"
              >
                Option Chain
              </Link>
              <Link
                href="/live-stream"
                className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold hover:bg-slate-500/10"
              >
                Live Stream
              </Link>
            </div>
          </div>
        </Panel>
      </div>

      {/* Open Positions & Recent Orders */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Current Positions" subtitle="Simulated / Broker isolated view">
          {positions.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No open positions.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th scope="col" className="py-2 pr-3">Contract</th>
                    <th scope="col" className="py-2 pr-3">Qty</th>
                    <th scope="col" className="py-2 pr-3">Avg</th>
                    <th scope="col" className="py-2 pr-3">CMP</th>
                    <th scope="col" className="py-2">Unrealized P&L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {positions.map((p) => (
                    <tr key={p.positionId}>
                      <td className="py-2 pr-3 font-mono font-semibold">{p.tradingSymbol}</td>
                      <td className="py-2 pr-3">{p.remainingQuantity}</td>
                      <td className="py-2 pr-3">₹{p.averageEntryPrice}</td>
                      <td className="py-2 pr-3">₹{p.currentMarketPrice}</td>
                      <td
                        className={`py-2 font-semibold ${
                          p.unrealizedPnlInr >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        ₹{p.unrealizedPnlInr.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Recent Orders" subtitle="Lifecycle tracked">
          {orders.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th scope="col" className="py-2 pr-3">Contract</th>
                    <th scope="col" className="py-2 pr-3">Side</th>
                    <th scope="col" className="py-2 pr-3">Qty</th>
                    <th scope="col" className="py-2 pr-3">Status</th>
                    <th scope="col" className="py-2">Mode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {orders.slice(0, 6).map((o) => (
                    <tr key={o.orderId}>
                      <td className="py-2 pr-3 font-mono">{o.tradingSymbol}</td>
                      <td className={`py-2 pr-3 font-semibold ${o.side === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {o.side}
                      </td>
                      <td className="py-2 pr-3">{o.quantity}</td>
                      <td className="py-2 pr-3">{o.status}</td>
                      <td className="py-2 text-[var(--text-secondary)]">{o.executionMode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
