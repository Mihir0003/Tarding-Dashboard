'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BrokerAccountSummary,
  Candle,
  ChartDrawing,
  DataFreshnessStatus,
  GlobalInstrument,
  GlobalQuote,
  GlobalSignalAnalysis,
  MarketRegion,
  MarketSessionSchedule,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import {
  CandlestickChart,
  IndicatorSeriesProps,
  OverlayVisibility,
} from '@/components/CandlestickChart';
import {
  DirectionBadge,
  FreshnessBadge,
  LoadingSkeleton,
  Panel,
} from '@/components/StatusBadges';
import {
  applyTickToCandle,
  FeedStreamState,
  getMarketDataManager,
  isFeedStale,
  StreamTelemetry,
  supportsBrowserWebSocket,
  TF_SECONDS,
} from '@/lib/client/marketDataManager';

const TIMEFRAMES: Timeframe[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '1d',
  '1w',
  '1M',
];

const REGIONS: MarketRegion[] = [
  'AUTO',
  'INDIA',
  'USA',
  'FOREX',
  'COMMODITIES',
  'CRYPTO',
  'GLOBAL_INDICES',
];

interface WatchlistQuoteRow {
  watchlistItem: { instrumentId: string; group: string; favorite: boolean; order: number };
  instrument: GlobalInstrument;
  session: MarketSessionSchedule;
  ok: boolean;
  statusCode: string;
  quote: GlobalQuote | null;
  error: string | null;
}

export default function DashboardPage() {
  const [region, setRegion] = useState<MarketRegion>('AUTO');
  const [autoSwitch, setAutoSwitch] = useState(true);
  const [autoReason, setAutoReason] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [instruments, setInstruments] = useState<GlobalInstrument[]>([]);
  const [selectedInstrumentId, setSelectedInstrumentId] = useState<string>('CRYPTO:BTCUSD');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');

  const [instrumentMeta, setInstrumentMeta] = useState<GlobalInstrument | null>(null);
  const [session, setSession] = useState<MarketSessionSchedule | null>(null);
  const [quote, setQuote] = useState<GlobalQuote | null>(null);
  const [priceFlash, setPriceFlash] = useState<'UP' | 'DOWN' | 'NONE'>('NONE');
  const [quoteFreshness, setQuoteFreshness] = useState<DataFreshnessStatus>('CONNECTING');
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [indicators, setIndicators] = useState<IndicatorSeriesProps | undefined>(undefined);
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [candleProvider, setCandleProvider] = useState<string>('Connecting...');
  const [candleError, setCandleError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<GlobalSignalAnalysis | null>(null);
  const [watchlistRows, setWatchlistRows] = useState<WatchlistQuoteRow[]>([]);
  const [watchlistOpen, setWatchlistOpen] = useState(true);
  const [brokers, setBrokers] = useState<BrokerAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [telemetry, setTelemetry] = useState<StreamTelemetry>({
    connectionState: 'CONNECTING',
    provider: 'Initializing...',
    exchange: '—',
    transport: 'NONE',
    lastEventUtc: null,
    lastEventEpochMs: null,
    lastSuccessFetchUtc: null,
    processingLatencyMs: null,
    p95ProcessingLatencyMs: null,
    exchangeAgeMs: null,
    eventsPerSecond: 0,
    reconnectAttempts: 0,
    isStale: false,
    error: null,
  });

  const [drawingPrice, setDrawingPrice] = useState('');
  const [drawingKind, setDrawingKind] = useState<ChartDrawing['kind']>('HORIZONTAL');
  const [drawingLabel, setDrawingLabel] = useState('');

  const [overlaysVisible, setOverlaysVisible] = useState<OverlayVisibility>({
    ema9: true,
    ema21: true,
    ema50: false,
    sma20: false,
    bollinger: false,
    supertrend: false,
    vwap: false,
    volume: true,
    levels: true,
    sweepsCisd: true,
    blocksFvg: true,
  });

  const activeSelectionRef = useRef({ instrumentId: selectedInstrumentId, timeframe });
  activeSelectionRef.current = { instrumentId: selectedInstrumentId, timeframe };
  const prevPriceRef = useRef<number | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // Load instrument catalog & auto-market selection
  useEffect(() => {
    fetch(`/api/global/instruments?region=${region}&q=${encodeURIComponent(searchQuery)}`, {
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setInstruments(d.instruments ?? []);
        if (d.autoSelection) {
          setAutoReason(d.autoSelection.reason);
          if (region === 'AUTO' && autoSwitch && d.autoSelection.selectedInstrumentId) {
            setSelectedInstrumentId(d.autoSelection.selectedInstrumentId);
          }
        }
      })
      .catch(() => {});
  }, [region, searchQuery, autoSwitch]);

  const refreshAnalysisOnly = useCallback(
    async (instId: string, tf: Timeframe) => {
      try {
        const aRes = await fetch('/api/global/analyse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instrumentId: instId,
            timeframe: tf,
            higherTimeframe: tf === '1h' || tf === '2h' || tf === '4h' || tf === '1d' ? '1d' : '1h',
          }),
        });
        if (aRes.ok && activeSelectionRef.current.instrumentId === instId) {
          const aJson = await aRes.json();
          setAnalysis(aJson.analysis ?? null);
        }
      } catch {
        // Non-fatal strategy refresh skip
      }
    },
    [],
  );

  const loadMarketView = useCallback(
    async (silentRefresh = false) => {
      const targetId = selectedInstrumentId;
      const targetTf = timeframe;
      const mySeq = ++reqSeqRef.current;

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      if (!silentRefresh) setLoading(true);
      const tStart = Date.now();
      try {
        const [qRes, cRes, aRes, wRes, bRes] = await Promise.all([
          fetch(`/api/global/quote?instrumentId=${encodeURIComponent(targetId)}`, {
            cache: 'no-store',
            signal: ctrl.signal,
          }),
          fetch(
            `/api/global/candles?instrumentId=${encodeURIComponent(targetId)}&timeframe=${targetTf}`,
            { cache: 'no-store', signal: ctrl.signal },
          ),
          fetch('/api/global/analyse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              instrumentId: targetId,
              timeframe: targetTf,
              higherTimeframe:
                targetTf === '1h' || targetTf === '2h' || targetTf === '4h' || targetTf === '1d'
                  ? '1d'
                  : '1h',
            }),
            signal: ctrl.signal,
          }),
          fetch('/api/global/quote?watchlist=true', {
            cache: 'no-store',
            signal: ctrl.signal,
          }),
          fetch('/api/brokers/status', { cache: 'no-store', signal: ctrl.signal }),
        ]);

        if (mySeq !== reqSeqRef.current) return;

        const qJson = await qRes.json().catch(() => null);
        if (qJson) {
          setInstrumentMeta(qJson.instrument ?? null);
          setSession(qJson.session ?? null);
          if (qJson.quote) {
            if (prevPriceRef.current !== null && qJson.quote.ltp !== prevPriceRef.current) {
              setPriceFlash(qJson.quote.ltp > prevPriceRef.current ? 'UP' : 'DOWN');
            }
            prevPriceRef.current = qJson.quote.ltp;
            setQuote(qJson.quote);
            setQuoteFreshness(qJson.quote.freshness);
            setQuoteError(null);

            if (!supportsBrowserWebSocket(targetId)) {
              const streamState: FeedStreamState = !qJson.session?.isOpen
                ? 'MARKET_CLOSED'
                : qJson.quote.isDelayed
                  ? 'DELAYED_DATA'
                  : 'REALTIME_SNAPSHOT';
              setTelemetry((prev) => ({
                ...prev,
                connectionState: streamState,
                provider: qJson.quote.provider,
                exchange: qJson.quote.exchange,
                transport: 'REST_SNAPSHOT',
                lastEventUtc: qJson.quote.timestampUtc,
                lastEventEpochMs: Date.parse(qJson.quote.timestampUtc) || Date.now(),
                lastSuccessFetchUtc: new Date().toISOString(),
                processingLatencyMs: Date.now() - tStart,
                isStale: false,
                error: null,
              }));
            }
          } else {
            setQuote(null);
            const fState: FeedStreamState =
              qRes.status === 429
                ? 'RATE_LIMITED'
                : qJson.status === 'AUTHENTICATION_REQUIRED'
                  ? 'AUTHENTICATION_REQUIRED'
                  : 'DATA_UNAVAILABLE';
            setQuoteFreshness(
              qJson.freshness ??
                (fState === 'AUTHENTICATION_REQUIRED' ? 'AUTHENTICATION_REQUIRED' : 'DATA_UNAVAILABLE'),
            );
            setQuoteError(qJson.error ?? 'DATA_UNAVAILABLE');
            setTelemetry((prev) => ({
              ...prev,
              connectionState: fState,
              provider: qJson.instrument?.exchange ?? 'Unconfigured',
              transport: 'NONE',
              isStale: false,
              error: qJson.error ?? 'Provider unavailable',
            }));
          }
        }

        const cJson = await cRes.json().catch(() => null);
        if (cJson) {
          setCandles(Array.isArray(cJson.candles) ? cJson.candles : []);
          setIndicators(cJson.indicators ?? undefined);
          setDrawings(cJson.drawings ?? []);
          setCandleProvider(cJson.provider ?? 'None');
          setCandleError(cRes.ok ? null : cJson.error ?? 'DATA_UNAVAILABLE');
        }

        if (aRes.ok) {
          const aJson = await aRes.json();
          setAnalysis(aJson.analysis ?? null);
        }
        if (wRes.ok) {
          const wJson = await wRes.json();
          setWatchlistRows(wJson.items ?? []);
        }
        if (bRes.ok) {
          const bJson = await bRes.json();
          setBrokers(bJson.brokers ?? []);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      } finally {
        if (mySeq === reqSeqRef.current) setLoading(false);
      }
    },
    [selectedInstrumentId, timeframe],
  );

  // Initial load & cancel on instrument/TF switch
  useEffect(() => {
    prevPriceRef.current = null;
    setPriceFlash('NONE');
    loadMarketView(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadMarketView]);

  // Genuine WebSocket Subscription + Incremental Chart, Watchlist & Strategy Updates
  useEffect(() => {
    const manager = getMarketDataManager();
    manager.ensureConnected(selectedInstrumentId);

    const unsubscribe = manager.subscribe((tick, wsTelemetry) => {
      // Update watchlist rows instantaneously for any incoming WS symbol
      setWatchlistRows((prev) =>
        prev.map((row) => {
          if (row.instrument.id !== tick.instrumentId) return row;
          const openRef = row.quote?.open ?? tick.open ?? tick.price;
          const chg = Number((tick.price - openRef).toFixed(4));
          const chgPct = openRef > 0 ? Number(((chg / openRef) * 100).toFixed(2)) : 0;
          return {
            ...row,
            ok: true,
            statusCode: 'OK',
            error: null,
            quote: {
              instrumentId: row.instrument.id,
              symbol: row.instrument.symbol,
              name: row.instrument.name,
              provider: tick.provider,
              exchange: tick.exchange,
              assetClass: row.instrument.assetClass,
              currency: row.instrument.currency,
              ltp: tick.price,
              open: openRef,
              high: Math.max(row.quote?.high ?? tick.price, tick.high ?? tick.price),
              low: Math.min(row.quote?.low ?? tick.price, tick.low ?? tick.price),
              prevClose: openRef,
              change: chg,
              changePct: chgPct,
              volume: tick.volume24h ?? row.quote?.volume ?? null,
              timestampUtc: tick.eventTimestampUtc,
              freshness: 'LIVE',
              isDelayed: false,
              marketSession: 'OPEN',
              isSimulated: false,
            },
          };
        }),
      );

      // Ignore ticks for other instruments on main chart/quote
      const current = activeSelectionRef.current;
      if (tick.instrumentId !== current.instrumentId) return;

      setTelemetry(wsTelemetry);
      setQuoteFreshness('LIVE');
      setQuoteError(null);
      setCandleProvider(tick.provider);
      setCandleError(null);

      if (prevPriceRef.current !== null && tick.price !== prevPriceRef.current) {
        setPriceFlash(tick.price > prevPriceRef.current ? 'UP' : 'DOWN');
      }
      prevPriceRef.current = tick.price;

      setQuote((prev) => {
        const openRef = tick.open ?? prev?.open ?? tick.price;
        const chg = Number((tick.price - openRef).toFixed(4));
        const chgPct = openRef > 0 ? Number(((chg / openRef) * 100).toFixed(2)) : 0;
        return {
          instrumentId: tick.instrumentId,
          symbol: tick.symbol,
          name: prev?.name ?? tick.symbol,
          provider: tick.provider,
          exchange: tick.exchange,
          assetClass: prev?.assetClass ?? 'CRYPTO',
          currency: prev?.currency ?? (tick.symbol.endsWith('USDT') ? 'USDT' : 'USD'),
          ltp: tick.price,
          open: openRef,
          high: tick.high ?? Math.max(prev?.high ?? tick.price, tick.price),
          low: tick.low ?? Math.min(prev?.low ?? tick.price, tick.price),
          prevClose: openRef,
          change: chg,
          changePct: chgPct,
          volume: tick.volume24h ?? prev?.volume ?? null,
          timestampUtc: tick.eventTimestampUtc,
          freshness: 'LIVE',
          isDelayed: false,
          marketSession: 'OPEN',
          isSimulated: false,
        };
      });

      let didRollOver = false;
      setCandles((prevCandles) => {
        if (prevCandles.length === 0) return prevCandles;
        const res = applyTickToCandle(
          prevCandles,
          tick.price,
          tick.lastSize,
          Math.floor(tick.eventEpochMs / 1000),
          TF_SECONDS[current.timeframe],
        );
        didRollOver = res.rolledOver;
        return res.candles;
      });

      // Re-evaluate closed-bar indicators & strategy only on bar boundary rollover
      if (didRollOver) {
        void refreshAnalysisOnly(current.instrumentId, current.timeframe);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [selectedInstrumentId, refreshAnalysisOnly]);

  // Automatic REST fallback polling for REST-only instruments & watchlist, plus stale guard
  useEffect(() => {
    const isWsSupported = supportsBrowserWebSocket(selectedInstrumentId);
    const pollIntervalMs = isWsSupported ? 20_000 : 8_000;

    const id = setInterval(() => {
      const manager = getMarketDataManager();
      const wsHealthy =
        isWsSupported && manager.telemetry.connectionState === 'LIVE_STREAMING';
      if (!wsHealthy) {
        void loadMarketView(true);
      }
    }, pollIntervalMs);

    const staleWatchdog = setInterval(() => {
      setTelemetry((prev) => {
        const openNow = session?.isOpen ?? true;
        const stale = isFeedStale(prev.lastEventEpochMs, openNow, 25_000);
        if (stale && !prev.isStale) {
          setQuoteFreshness('STALE');
          return {
            ...prev,
            isStale: true,
            connectionState: 'STALE_DATA',
            error: 'No market event received within freshness window (>25s). Trade proposals blocked.',
          };
        }
        return prev;
      });
    }, 5_000);

    return () => {
      clearInterval(id);
      clearInterval(staleWatchdog);
    };
  }, [selectedInstrumentId, session?.isOpen, loadMarketView]);

  const filteredWatchlist = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return watchlistRows;
    return watchlistRows.filter(
      (r) =>
        r.instrument.symbol.toLowerCase().includes(q) ||
        r.instrument.name.toLowerCase().includes(q),
    );
  }, [watchlistRows, searchQuery]);

  const handleSelectInstrument = (id: string, targetRegion?: MarketRegion) => {
    if (targetRegion && targetRegion !== 'AUTO') {
      setAutoSwitch(false);
      setRegion(targetRegion);
    } else {
      setAutoSwitch(false);
    }
    setSelectedInstrumentId(id);
  };

  const handleAddDrawing = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(drawingPrice);
    if (!Number.isFinite(p) || p <= 0) return;
    const res = await fetch('/api/global/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        addDrawing: {
          id: `drw-${Date.now()}`,
          instrumentId: selectedInstrumentId,
          timeframe,
          kind: drawingKind,
          label: drawingLabel.trim() || `${drawingKind} ${p}`,
          price: p,
          color:
            drawingKind === 'STOP_LOSS'
              ? '#ef4444'
              : drawingKind === 'TARGET'
                ? '#10b981'
                : '#06b6d4',
          createdAtUtc: new Date().toISOString(),
        },
      }),
    });
    if (res.ok) {
      setDrawingPrice('');
      setDrawingLabel('');
      await loadMarketView(true);
    }
  };

  const handleClearDrawings = async () => {
    await fetch('/api/global/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clearDrawingsFor: { instrumentId: selectedInstrumentId, timeframe },
      }),
    });
    await loadMarketView(true);
  };

  const handleToggleFavorite = async (id: string) => {
    await fetch('/api/global/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toggleFavoriteInstrumentId: id }),
    });
    await loadMarketView(true);
  };

  return (
    <div className="space-y-4">
      {/* Global Market Switcher & Search Header */}
      <div className="terminal-panel rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {REGIONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRegion(r);
                  if (r === 'AUTO') setAutoSwitch(true);
                  else setAutoSwitch(false);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  region === r
                    ? 'border-cyan-500/40 bg-cyan-500/20 text-cyan-300'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {r.replace('_', ' ')}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search global symbols (BTC, NIFTY, AAPL, EURUSD, XAUUSD)..."
              className="w-60 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="Global Instrument Selector"
              value={selectedInstrumentId}
              onChange={(e) => handleSelectInstrument(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 text-xs font-semibold"
            >
              {instruments.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.symbol} · {inst.exchange} ({inst.currency})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                getMarketDataManager().reconnectAll();
                void loadMarketView(true);
              }}
              className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300"
              title="Manual emergency fallback refresh & WebSocket reconnect"
            >
              Reconnect / Refresh
            </button>
          </div>
        </div>

        {autoReason && region === 'AUTO' && (
          <p className="text-[11px] text-cyan-300/90">
            <strong>Auto-Switch Policy:</strong> {autoReason}
          </p>
        )}
      </div>

      {/* Real-Time Feed Status & Latency Panel */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        <Panel
          className="lg:col-span-2"
          title={
            instrumentMeta
              ? `${instrumentMeta.symbol} — ${instrumentMeta.name}`
              : selectedInstrumentId
          }
          subtitle={
            instrumentMeta
              ? `${instrumentMeta.exchange} · ${instrumentMeta.assetClass} · ${instrumentMeta.currency}`
              : 'Loading metadata'
          }
          right={<FreshnessBadge freshness={quoteFreshness} />}
        >
          {quote ? (
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <div
                  className={`font-mono text-2xl font-bold tabular-nums transition-colors duration-300 ${
                    priceFlash === 'UP'
                      ? 'text-emerald-400'
                      : priceFlash === 'DOWN'
                        ? 'text-red-400'
                        : 'text-[var(--text-primary)]'
                  }`}
                >
                  {quote.ltp.toLocaleString('en-US', { maximumFractionDigits: 4 })}{' '}
                  <span className="text-sm font-normal text-[var(--text-secondary)]">
                    {quote.currency}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Source: {quote.provider} ({quote.isDelayed ? 'Delayed' : 'Live'}) · Event:{' '}
                  {quote.timestampUtc.slice(11, 23)} UTC
                </p>
              </div>
              <div className="text-right font-mono text-xs tabular-nums">
                <div className={quote.change >= 0 ? 'font-bold text-emerald-400' : 'font-bold text-red-400'}>
                  {quote.change >= 0 ? '+' : ''}
                  {quote.change} ({quote.changePct}%)
                </div>
                <div className="text-[var(--text-secondary)]">
                  H {quote.high} / L {quote.low}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1 text-xs">
              <div className="font-bold text-amber-400">{quoteFreshness}</div>
              <p className="text-[var(--text-secondary)]">
                {quoteError ?? 'No authorized provider connected for this instrument.'}
              </p>
            </div>
          )}
        </Panel>

        <Panel
          title="Live Feed & Latency Telemetry"
          subtitle={`${telemetry.transport} · ${telemetry.exchange}`}
        >
          <div className="space-y-1 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span>Stream State</span>
              <strong
                className={
                  telemetry.connectionState === 'LIVE_STREAMING'
                    ? 'text-emerald-400'
                    : telemetry.connectionState === 'REALTIME_SNAPSHOT' ||
                        telemetry.connectionState === 'RECONNECTING' ||
                        telemetry.connectionState === 'CONNECTING'
                      ? 'text-cyan-300'
                      : 'text-amber-400'
                }
              >
                {telemetry.connectionState.replace(/_/g, ' ')}
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span>Proc / P95 Latency</span>
              <span className="font-mono">
                {telemetry.processingLatencyMs !== null ? `${telemetry.processingLatencyMs}ms` : '—'}
                {telemetry.p95ProcessingLatencyMs !== null
                  ? ` / ${telemetry.p95ProcessingLatencyMs}ms`
                  : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Rate / Event Age</span>
              <span className="font-mono">
                {telemetry.eventsPerSecond}/s ·{' '}
                {telemetry.exchangeAgeMs !== null ? `${telemetry.exchangeAgeMs}ms` : '—'}
              </span>
            </div>
            {session && (
              <p className="text-[10px] text-[var(--text-secondary)]">
                Session: {session.phase} · {session.nextChangeLabel}
              </p>
            )}
          </div>
        </Panel>

        <Panel
          title="Broker Execution & Safety"
          subtitle="Independent from Market Data Feed"
          right={<Link href="/brokers" className="text-xs text-cyan-400 hover:underline">Manage</Link>}
        >
          <div className="space-y-1.5 text-xs">
            {brokers.length === 0 ? (
              <p className="text-amber-400 font-semibold">NOT_CONNECTED (Analysis Only)</p>
            ) : (
              brokers.map((b) => (
                <div key={b.brokerId} className="flex items-center justify-between">
                  <span>{b.displayName}</span>
                  <span className={b.status === 'CONNECTED' ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                    {b.status === 'CONNECTED' ? `₹${b.availableFundsInr.toLocaleString('en-IN')}` : 'NOT_CONNECTED'}
                  </span>
                </div>
              ))
            )}
            <p className="text-[10px] text-[var(--text-muted)]">
              Auto Stream active by default. Real-money execution locked (`LIVE_TRADING_ENABLED=false`).
            </p>
          </div>
        </Panel>
      </div>

      {/* Main Incremental Chart + Real-Time Global Watchlist */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          className={watchlistOpen ? 'xl:col-span-8' : 'xl:col-span-12'}
          title={`${instrumentMeta?.symbol ?? selectedInstrumentId} (${timeframe})`}
          subtitle={`Data Source: ${candleProvider}`}
          right={
            <div className="flex flex-wrap items-center gap-1">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded px-2 py-1 text-[11px] font-semibold ${
                    timeframe === tf
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-[var(--text-secondary)] hover:bg-slate-500/10'
                  }`}
                >
                  {tf}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setWatchlistOpen((v) => !v)}
                className="ml-1 rounded border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)]"
              >
                {watchlistOpen ? 'Hide Watchlist' : 'Show Watchlist'}
              </button>
            </div>
          }
        >
          <div className="mb-2.5 flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ['ema9', 'EMA 9'],
                ['ema21', 'EMA 21'],
                ['ema50', 'EMA 50'],
                ['sma20', 'SMA 20'],
                ['bollinger', 'Bollinger'],
                ['supertrend', 'Supertrend'],
                ['vwap', 'VWAP'],
                ['volume', 'Volume'],
                ['levels', 'Structure'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setOverlaysVisible((prev) => ({ ...prev, [k]: !prev[k] }))}
                className={`rounded border px-2 py-0.5 ${
                  overlaysVisible[k]
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading && candles.length === 0 ? (
            <LoadingSkeleton rows={6} />
          ) : candles.length === 0 ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs">
              <p className="font-bold text-amber-400">DATA_UNAVAILABLE</p>
              <p className="mt-1 max-w-md text-[var(--text-secondary)]">
                {candleError ?? 'No authorized candle provider available for this asset.'}
              </p>
            </div>
          ) : (
            <CandlestickChart
              seriesKey={`${selectedInstrumentId}:${timeframe}`}
              candles={candles}
              indicators={indicators}
              overlays={analysis?.overlays ?? []}
              drawings={drawings}
              visibility={overlaysVisible}
              stopLevel={analysis?.stopLossLevel ?? null}
              targetLevel={analysis?.targetLevels?.[0] ?? null}
              timeframeSeconds={TF_SECONDS[timeframe]}
            />
          )}

          <form onSubmit={handleAddDrawing} className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <select
              value={drawingKind}
              onChange={(e) => setDrawingKind(e.target.value as ChartDrawing['kind'])}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1"
            >
              <option value="HORIZONTAL">Horizontal Level</option>
              <option value="SUPPORT">Support</option>
              <option value="RESISTANCE">Resistance</option>
              <option value="ENTRY">Entry Line</option>
              <option value="STOP_LOSS">Stop Loss</option>
              <option value="TARGET">Target Line</option>
            </select>
            <input
              type="number"
              step="any"
              value={drawingPrice}
              onChange={(e) => setDrawingPrice(e.target.value)}
              placeholder="Price level"
              className="w-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1 font-mono"
            />
            <input
              type="text"
              value={drawingLabel}
              onChange={(e) => setDrawingLabel(e.target.value)}
              placeholder="Label (optional)"
              className="w-36 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1"
            />
            <button
              type="submit"
              className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-semibold text-cyan-300"
            >
              Add Price Line
            </button>
            {drawings.length > 0 && (
              <button
                type="button"
                onClick={handleClearDrawings}
                className="rounded border border-red-500/40 px-2 py-1 text-red-300"
              >
                Clear ({drawings.length})
              </button>
            )}
          </form>
        </Panel>

        {watchlistOpen && (
          <Panel
            className="xl:col-span-4"
            title="Global Watchlist (Live Stream)"
            subtitle="Auto-updating via multiplexed WebSocket / REST fallback"
          >
            <div className="max-h-[540px] space-y-1.5 overflow-y-auto overscroll-contain text-xs">
              {filteredWatchlist.map((row) => (
                <div
                  key={row.instrument.id}
                  onClick={() => handleSelectInstrument(row.instrument.id, row.instrument.region)}
                  className={`cursor-pointer rounded-lg border p-2 transition-colors ${
                    selectedInstrumentId === row.instrument.id
                      ? 'border-cyan-500/50 bg-cyan-500/10'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] hover:border-cyan-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Favorite ${row.instrument.symbol}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFavorite(row.instrument.id);
                        }}
                        className={row.watchlistItem.favorite ? 'text-amber-400' : 'text-slate-500'}
                      >
                        ★
                      </button>
                      <strong className="truncate">{row.instrument.symbol}</strong>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {row.instrument.exchange}
                      </span>
                    </div>
                    {row.quote ? (
                      <span className="font-mono font-bold tabular-nums">
                        {row.quote.ltp.toLocaleString('en-US', { maximumFractionDigits: 4 })}{' '}
                        {row.instrument.currency}
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold text-amber-400">
                        {row.statusCode === 'AUTHENTICATION_REQUIRED' ? 'AUTH REQ' : 'UNAVAILABLE'}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                    <span>{row.quote ? row.quote.provider : row.session.phase}</span>
                    {row.quote && (
                      <span className={row.quote.change >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                        {row.quote.change >= 0 ? '+' : ''}
                        {row.quote.changePct}%
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}
      </div>

      {/* Multi-Asset Signal Engine Analysis */}
      <Panel
        title="Multi-Asset Quantitative Signal Analysis"
        subtitle={
          analysis?.isAnalysisOnly
            ? 'Analysis Only (No connected broker executes this international instrument)'
            : 'Requires verified option-chain & risk approval before execution'
        }
        right={
          analysis && (
            <div className="flex items-center gap-2">
              <DirectionBadge direction={analysis.direction} />
              <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-xs font-bold text-cyan-300">
                {telemetry.isStale ? 'NO_TRADE (STALE)' : analysis.state}
              </span>
            </div>
          )
        }
      >
        {!analysis ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div className="space-y-1">
              <div className="text-[var(--text-secondary)]">Setup Lifecycle & Entry</div>
              <div>
                Lifecycle: <strong>{telemetry.isStale ? 'NO_SETUP' : analysis.setupLifecycle}</strong> · HTF (
                {analysis.higherTimeframe}): <strong>{analysis.higherTimeframeBias}</strong>
              </div>
              <p className="text-[var(--text-primary)]">{analysis.entryCondition}</p>
              {analysis.stopLossLevel && (
                <p className="font-mono text-amber-300">
                  SL: {analysis.stopLossLevel} {analysis.currency} | Targets:{' '}
                  {analysis.targetLevels.join(', ')} {analysis.currency}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <div className="text-[var(--text-secondary)]">Supporting Indicators</div>
              <ul className="list-disc pl-4 space-y-0.5 text-emerald-300">
                {analysis.supportingIndicators.length === 0 ? (
                  <li className="text-[var(--text-muted)]">None confirmed yet</li>
                ) : (
                  analysis.supportingIndicators.map((s, i) => <li key={i}>{s}</li>)
                )}
              </ul>
            </div>

            <div className="space-y-1">
              <div className="text-[var(--text-secondary)]">Conflicting Evidence & Invalidation</div>
              <ul className="list-disc pl-4 space-y-0.5 text-amber-300">
                {analysis.conflictingIndicators.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
              <p className="text-[11px] text-[var(--text-secondary)]">{analysis.holdingGuidance}</p>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
