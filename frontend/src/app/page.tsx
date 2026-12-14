'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BrokerAccountSummary,
  Candle,
  ChangeMethodology,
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
  getGlobalInstrumentById,
  getTradingViewEquivalent,
} from '@liquidity-intelligence/strategy-engine';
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
  computeChangeMetrics,
  FeedStreamState,
  formatLatencyMs,
  getMarketDataManager,
  isFeedStale,
  ProviderMode,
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

interface DailyReferenceInfo {
  dailyOpenPrice: number;
  dailyHighPrice: number;
  dailyLowPrice: number;
  dailyOpenTimestampUtc: string;
  prevDailyClose: number | null;
}

export default function DashboardPage() {
  const [region, setRegion] = useState<MarketRegion>('AUTO');
  const [autoSwitch, setAutoSwitch] = useState(true);
  const [autoReason, setAutoReason] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [instruments, setInstruments] = useState<GlobalInstrument[]>([]);
  const [selectedInstrumentId, setSelectedInstrumentId] = useState<string>('CRYPTO:BTCUSD');
  const [selectedExchangeOverride, setSelectedExchangeOverride] = useState<string>('');
  const [providerMode, setProviderMode] = useState<ProviderMode>('STRICT_EXCHANGE');
  const [activeExchangeState, setActiveExchangeState] = useState<string>('');
  const [changeBasis, setChangeBasis] = useState<ChangeMethodology>('ROLLING_24H');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');

  // Synchronous canonical instrument identity & separated requested vs active exchange
  const canonicalInstrument = useMemo(
    () => getGlobalInstrumentById(selectedInstrumentId) ?? null,
    [selectedInstrumentId],
  );
  const requestedExchange =
    selectedExchangeOverride || canonicalInstrument?.exchange || '';
  const activeExchange = activeExchangeState || requestedExchange;
  const tradingViewSymbol = canonicalInstrument
    ? getTradingViewEquivalent(canonicalInstrument, activeExchange)
    : '';

  const [session, setSession] = useState<MarketSessionSchedule | null>(null);
  const [quote, setQuote] = useState<GlobalQuote | null>(null);
  const [dailyRef, setDailyRef] = useState<DailyReferenceInfo | null>(null);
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
    providerMode: 'STRICT_EXCHANGE',
    requestedExchange: 'COINBASE',
    provider: 'Initializing...',
    exchange: '—',
    transport: 'NONE',
    lastEventUtc: null,
    lastEventEpochMs: null,
    lastSuccessFetchUtc: null,
    processingLatencyMs: null,
    medianProcessingLatencyMs: null,
    p95ProcessingLatencyMs: null,
    connectionLatencyMs: null,
    exchangeAgeMs: null,
    eventsPerSecond: 0,
    reconnectAttempts: 0,
    fallbackActive: false,
    fallbackReason: null,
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

  const activeSelectionRef = useRef({
    instrumentId: selectedInstrumentId,
    exchange: activeExchange,
    timeframe,
  });
  activeSelectionRef.current = {
    instrumentId: selectedInstrumentId,
    exchange: activeExchange,
    timeframe,
  };
  const prevPriceRef = useRef<number | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const hasAutoSelectedOnceRef = useRef(false);
  const lastFallbackFlagRef = useRef(false);

  // Supported exchanges dropdown options per instrument
  const availableExchanges = useMemo(() => {
    if (!canonicalInstrument) return [];
    const list = new Set<string>([canonicalInstrument.exchange]);
    if (canonicalInstrument.providerSymbols.coinbase) list.add('COINBASE');
    if (canonicalInstrument.providerSymbols.kraken) list.add('KRAKEN');
    if (canonicalInstrument.providerSymbols.binance) list.add('BINANCE');
    return Array.from(list);
  }, [canonicalInstrument]);

  // Restore non-sensitive UI layout preferences only (never credentials or market secrets)
  const prefsHydratedRef = useRef(false);
  useEffect(() => {
    try {
      const savedInst = window.localStorage.getItem('li_last_instrument');
      const savedRegion = window.localStorage.getItem('li_last_region') as MarketRegion | null;
      const savedTf = window.localStorage.getItem('li_last_timeframe') as Timeframe | null;
      if (savedInst && getGlobalInstrumentById(savedInst)) {
        hasAutoSelectedOnceRef.current = true;
        setAutoSwitch(false);
        setSelectedInstrumentId(savedInst);
      }
      if (
        savedRegion &&
        ['AUTO', 'INDIA', 'USA', 'FOREX', 'COMMODITIES', 'CRYPTO', 'GLOBAL_INDICES'].includes(
          savedRegion,
        )
      ) {
        setRegion(savedRegion);
      }
      if (savedTf && ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w'].includes(savedTf)) {
        setTimeframe(savedTf);
      }
    } catch {
      // Storage unavailable (private browsing / SSR guard)
    } finally {
      prefsHydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!prefsHydratedRef.current) return;
    try {
      window.localStorage.setItem('li_last_instrument', selectedInstrumentId);
      window.localStorage.setItem('li_last_region', region);
      window.localStorage.setItem('li_last_timeframe', timeframe);
    } catch {
      // Ignore storage quota errors
    }
  }, [selectedInstrumentId, region, timeframe]);

  // Load instrument catalog & run AUTO selection only on initial mount or explicit AUTO click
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
          if (
            region === 'AUTO' &&
            autoSwitch &&
            !hasAutoSelectedOnceRef.current &&
            d.autoSelection.selectedInstrumentId
          ) {
            hasAutoSelectedOnceRef.current = true;
            setSelectedInstrumentId(d.autoSelection.selectedInstrumentId);
            setSelectedExchangeOverride('');
          }
        }
      })
      .catch(() => {});
  }, [region, searchQuery, autoSwitch]);

  const refreshAnalysisOnly = useCallback(
    async (instId: string, tf: Timeframe, exchangeForAnalysis?: string) => {
      const targetExch = exchangeForAnalysis || activeSelectionRef.current.exchange;
      try {
        const aRes = await fetch('/api/global/analyse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instrumentId: instId,
            exchange: targetExch || undefined,
            providerMode,
            timeframe: tf,
            higherTimeframe:
              tf === '1h' || tf === '2h' || tf === '4h' || tf === '1d' ? '1d' : '1h',
          }),
        });
        if (aRes.ok && activeSelectionRef.current.instrumentId === instId) {
          const aJson = await aRes.json();
          if (aJson.analysis?.instrumentId === instId) {
            setAnalysis(aJson.analysis);
          }
        }
      } catch {
        // Non-fatal strategy refresh skip
      }
    },
    [providerMode],
  );

  const loadMarketView = useCallback(
    async (silentRefresh = false, exchangeParam?: string) => {
      const targetId = selectedInstrumentId;
      const targetTf = timeframe;
      const targetExch = exchangeParam ?? requestedExchange;
      const mySeq = ++reqSeqRef.current;

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      if (!silentRefresh) setLoading(true);
      const tStart = performance.now();
      const exchQuery = targetExch
        ? `&exchange=${encodeURIComponent(targetExch)}&providerMode=${providerMode}`
        : `&providerMode=${providerMode}`;

      try {
        const [qRes, cRes, aRes, wRes, bRes] = await Promise.all([
          fetch(`/api/global/quote?instrumentId=${encodeURIComponent(targetId)}${exchQuery}`, {
            cache: 'no-store',
            signal: ctrl.signal,
          }),
          fetch(
            `/api/global/candles?instrumentId=${encodeURIComponent(targetId)}&timeframe=${targetTf}${exchQuery}`,
            { cache: 'no-store', signal: ctrl.signal },
          ),
          fetch('/api/global/analyse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              instrumentId: targetId,
              exchange: targetExch || undefined,
              providerMode,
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

        // Race protection: drop responses if user switched instruments in the meantime
        if (
          mySeq !== reqSeqRef.current ||
          activeSelectionRef.current.instrumentId !== targetId ||
          activeSelectionRef.current.timeframe !== targetTf
        ) {
          return;
        }

        const qJson = await qRes.json().catch(() => null);
        if (qJson && qJson.instrument?.id === targetId) {
          setSession(qJson.session ?? null);
          if (qJson.quote && qJson.quote.instrumentId === targetId) {
            if (prevPriceRef.current !== null && qJson.quote.ltp !== prevPriceRef.current) {
              setPriceFlash(qJson.quote.ltp > prevPriceRef.current ? 'UP' : 'DOWN');
            }
            prevPriceRef.current = qJson.quote.ltp;
            setQuote(qJson.quote);
            setActiveExchangeState(qJson.quote.exchange);
            setQuoteFreshness(qJson.quote.freshness);
            setQuoteError(null);

            const manager = getMarketDataManager();
            if (!supportsBrowserWebSocket(targetId) || manager.telemetry.connectionState !== 'LIVE_STREAMING') {
              const streamState: FeedStreamState = !qJson.session?.isOpen
                ? 'MARKET_CLOSED'
                : qJson.quote.isDelayed
                  ? 'DELAYED_DATA'
                  : 'REALTIME_SNAPSHOT';
              setTelemetry((prev) => ({
                ...prev,
                connectionState: streamState,
                providerMode,
                requestedExchange: targetExch || qJson.quote.exchange,
                provider: qJson.quote.provider,
                exchange: qJson.quote.exchange,
                transport: 'REST_SNAPSHOT',
                lastEventUtc: qJson.quote.timestampUtc,
                lastEventEpochMs: Date.parse(qJson.quote.timestampUtc) || Date.now(),
                lastSuccessFetchUtc: new Date().toISOString(),
                processingLatencyMs: Number((performance.now() - tStart).toFixed(2)),
                isStale: false,
                fallbackActive:
                  Boolean(targetExch) &&
                  qJson.quote.exchange.toUpperCase() !== targetExch.toUpperCase(),
                fallbackReason:
                  Boolean(targetExch) &&
                  qJson.quote.exchange.toUpperCase() !== targetExch.toUpperCase()
                    ? `${targetExch} unavailable; active REST fallback ${qJson.quote.exchange}.`
                    : null,
                error: null,
              }));
            }
          } else {
            // Only overwrite quote with error state if WS isn't already streaming this exact allowed exchange
            const manager = getMarketDataManager();
            const wsTick = manager.getLatestTick(
              targetId,
              providerMode === 'STRICT_EXCHANGE' ? targetExch : undefined,
            );
            if (!wsTick || manager.telemetry.connectionState !== 'LIVE_STREAMING') {
              setQuote(null);
              const fState: FeedStreamState =
                qRes.status === 429
                  ? 'RATE_LIMITED'
                  : qJson.status === 'AUTHENTICATION_REQUIRED'
                    ? 'AUTHENTICATION_REQUIRED'
                    : 'DATA_UNAVAILABLE';
              setQuoteFreshness(
                qJson.freshness ??
                  (fState === 'AUTHENTICATION_REQUIRED'
                    ? 'AUTHENTICATION_REQUIRED'
                    : 'DATA_UNAVAILABLE'),
              );
              setQuoteError(qJson.error ?? 'DATA_UNAVAILABLE');
              setTelemetry((prev) => ({
                ...prev,
                connectionState: fState,
                providerMode,
                requestedExchange: targetExch || (qJson.instrument?.exchange ?? '—'),
                provider: `${targetExch || qJson.instrument?.exchange || 'Provider'} (Unavailable)`,
                exchange: targetExch || (qJson.instrument?.exchange ?? '—'),
                transport: 'NONE',
                isStale: false,
                fallbackActive: false,
                fallbackReason: null,
                error: qJson.error ?? 'Provider unavailable',
              }));
            }
          }
        }

        const cJson = await cRes.json().catch(() => null);
        if (cJson && cJson.instrument?.id === targetId) {
          setCandles(Array.isArray(cJson.candles) ? cJson.candles : []);
          setDailyRef(cJson.dailyReference ?? null);
          setIndicators(cJson.indicators ?? undefined);
          setDrawings(cJson.drawings ?? []);
          setCandleProvider(cJson.provider ?? 'None');
          setCandleError(cRes.ok ? null : cJson.error ?? 'DATA_UNAVAILABLE');
        }

        if (aRes.ok) {
          const aJson = await aRes.json();
          if (aJson.analysis?.instrumentId === targetId) {
            setAnalysis(aJson.analysis);
          }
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
    [selectedInstrumentId, requestedExchange, providerMode, timeframe],
  );

  // Synchronous state reset on instrument, requested exchange, providerMode, or timeframe switch
  useEffect(() => {
    abortRef.current?.abort();
    prevPriceRef.current = null;
    lastFallbackFlagRef.current = false;
    setPriceFlash('NONE');
    setActiveExchangeState('');
    setQuote(null);
    setDailyRef(null);
    setCandles([]);
    setIndicators(undefined);
    setAnalysis(null);
    setQuoteError(null);
    setCandleError(null);
    setQuoteFreshness('CONNECTING');
    setCandleProvider('Connecting...');
    setTelemetry((prev) => ({
      ...prev,
      connectionState: 'CONNECTING',
      providerMode,
      requestedExchange: requestedExchange || '—',
      exchange: requestedExchange || '—',
      provider: 'Connecting...',
      lastEventUtc: null,
      lastEventEpochMs: null,
      isStale: false,
      fallbackActive: false,
      fallbackReason: null,
      error: null,
    }));

    void loadMarketView(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [selectedInstrumentId, requestedExchange, providerMode, timeframe, canonicalInstrument, loadMarketView]);

  // Genuine WebSocket Subscription + Strict/Fallback Synchronization + Incremental Updates
  useEffect(() => {
    const manager = getMarketDataManager();
    manager.ensureConnected(selectedInstrumentId, requestedExchange || undefined, providerMode);

    const handleStatusChange = (wsTelemetry: StreamTelemetry) => {
      if (wsTelemetry.providerMode !== providerMode) return;
      setTelemetry(wsTelemetry);
      if (wsTelemetry.fallbackActive !== lastFallbackFlagRef.current) {
        lastFallbackFlagRef.current = wsTelemetry.fallbackActive;
        // Invalidate previous provider strategy & candles cleanly and reload active exchange history
        setCandles([]);
        setIndicators(undefined);
        setAnalysis(null);
        setActiveExchangeState(wsTelemetry.exchange);
        void loadMarketView(true, wsTelemetry.exchange);
      }
    };

    const unsubscribe = manager.subscribe((tick, wsTelemetry) => {
      // 1. Update watchlist rows instantaneously (strictly matched by instrumentId)
      setWatchlistRows((prev) =>
        prev.map((row) => {
          if (row.instrument.id !== tick.instrumentId) return row;
          const openRef = tick.open ?? row.quote?.open ?? tick.price;
          const metrics = computeChangeMetrics(tick.price, openRef, row.instrument.pricePrecision ?? 2);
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
              high: tick.high ?? Math.max(row.quote?.high ?? tick.price, tick.price),
              low: tick.low ?? Math.min(row.quote?.low ?? tick.price, tick.price),
              prevClose: openRef,
              change: metrics?.absoluteChange ?? 0,
              changePct: metrics?.percentChange ?? 0,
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

      // 2. Strict identity & mode check before mutating active chart/quote state
      const current = activeSelectionRef.current;
      if (tick.instrumentId !== current.instrumentId) return;
      if (
        providerMode === 'STRICT_EXCHANGE' &&
        requestedExchange &&
        tick.exchange.toUpperCase() !== requestedExchange.toUpperCase()
      ) {
        return;
      }

      const canonical = getGlobalInstrumentById(tick.instrumentId);
      if (!canonical) return;

      // Sync active exchange & reload exchange-specific historical candles cleanly on fallback or recovery transition
      if (wsTelemetry.fallbackActive !== lastFallbackFlagRef.current) {
        lastFallbackFlagRef.current = wsTelemetry.fallbackActive;
        setCandles([]);
        setIndicators(undefined);
        setAnalysis(null);
        void loadMarketView(true, tick.exchange);
      }

      setActiveExchangeState(tick.exchange);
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
        const sameInstPrev =
          prev && prev.instrumentId === canonical.id && prev.exchange === tick.exchange
            ? prev
            : null;
        const openRef = tick.open ?? sameInstPrev?.open ?? tick.price;
        const metrics = computeChangeMetrics(tick.price, openRef, canonical.pricePrecision ?? 2);
        return {
          instrumentId: canonical.id,
          symbol: canonical.symbol,
          name: canonical.name,
          provider: tick.provider,
          exchange: tick.exchange,
          assetClass: canonical.assetClass,
          currency: canonical.currency,
          ltp: tick.price,
          open: openRef,
          high: tick.high ?? sameInstPrev?.high ?? tick.price,
          low: tick.low ?? sameInstPrev?.low ?? tick.price,
          prevClose: openRef,
          change: metrics?.absoluteChange ?? 0,
          changePct: metrics?.percentChange ?? 0,
          changeMethodology: 'ROLLING_24H',
          priceType: 'LAST_TRADE',
          volume: tick.volume24h ?? sameInstPrev?.volume ?? null,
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

      if (didRollOver) {
        void refreshAnalysisOnly(current.instrumentId, current.timeframe, tick.exchange);
      }
    }, handleStatusChange);

    return () => {
      unsubscribe();
    };
  }, [selectedInstrumentId, requestedExchange, providerMode, refreshAnalysisOnly, loadMarketView]);

  // Automatic REST fallback polling + open-session stale watchdog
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

    const handleVisibilityOrOnline = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setQuoteFreshness('DISCONNECTED');
        setTelemetry((prev) => ({
          ...prev,
          isStale: true,
          connectionState: 'DATA_UNAVAILABLE',
          error: 'Device offline. Market feed paused — no synthetic fallback active.',
        }));
        return;
      }
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void loadMarketView(true);
      }
    };

    const handleOffline = () => {
      setQuoteFreshness('DISCONNECTED');
      setTelemetry((prev) => ({
        ...prev,
        isStale: true,
        connectionState: 'DATA_UNAVAILABLE',
        error: 'Device offline. Market feed paused — no synthetic fallback active.',
      }));
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleVisibilityOrOnline);
      window.addEventListener('offline', handleOffline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    }

    return () => {
      clearInterval(id);
      clearInterval(staleWatchdog);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleVisibilityOrOnline);
        window.removeEventListener('offline', handleOffline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      }
    };
  }, [selectedInstrumentId, session?.isOpen, loadMarketView]);

  // Displayed Change Metrics honoring explicit selected Reference Methodology (24H vs Daily UTC vs Session)
  const displayedChange = useMemo(() => {
    if (!quote || !canonicalInstrument) return null;
    const prec = canonicalInstrument.pricePrecision ?? 2;
    if (changeBasis === 'DAILY_CANDLE_UTC' && dailyRef?.dailyOpenPrice) {
      const m = computeChangeMetrics(quote.ltp, dailyRef.dailyOpenPrice, prec);
      if (m) {
        return {
          absoluteChange: m.absoluteChange as number | null,
          percentChange: m.percentChange as number | null,
          referencePrice: dailyRef.dailyOpenPrice,
          referenceLabel: 'Daily Open (00:00 UTC)',
          referenceTimestampUtc: dailyRef.dailyOpenTimestampUtc,
          periodHigh: dailyRef.dailyHighPrice,
          periodLow: dailyRef.dailyLowPrice,
          periodLabel: 'Daily Candle H / L',
        };
      }
    }
    const baseRef = quote.open > 0 ? quote.open : (quote.prevClose ?? 0);
    const hasValidRef = Number.isFinite(baseRef) && baseRef > 0;
    return {
      absoluteChange: hasValidRef ? quote.change : null,
      percentChange: hasValidRef ? quote.changePct : null,
      referencePrice: hasValidRef ? baseRef : null,
      referenceLabel:
        canonicalInstrument.region === 'CRYPTO' ? 'Rolling 24H Open' : 'Session / Prev Close',
      referenceTimestampUtc: quote.referenceTimestampUtc ?? quote.timestampUtc,
      periodHigh: quote.high,
      periodLow: quote.low,
      periodLabel: canonicalInstrument.region === 'CRYPTO' ? '24H H / L' : 'Session H / L',
    };
  }, [quote, canonicalInstrument, changeBasis, dailyRef]);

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
    hasAutoSelectedOnceRef.current = true;
    setAutoSwitch(false);
    if (targetRegion && targetRegion !== 'AUTO') {
      setRegion(targetRegion);
    }
    setSelectedExchangeOverride('');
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
      {/* Global Market Switcher & Canonical Instrument / Exchange Bar */}
      <div className="terminal-panel rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {REGIONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRegion(r);
                  if (r === 'AUTO') {
                    hasAutoSelectedOnceRef.current = false;
                    setAutoSwitch(true);
                  } else {
                    setAutoSwitch(false);
                  }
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
              placeholder="Search symbols (ETHUSD, BTCUSD, NIFTY, AAPL, EURUSD)..."
              className="w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 text-xs"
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

            {availableExchanges.length > 1 && (
              <select
                aria-label="Exchange Selector"
                value={requestedExchange}
                onChange={(e) => setSelectedExchangeOverride(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1.5 text-xs"
              >
                {availableExchanges.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Provider Mode"
              value={providerMode}
              onChange={(e) => setProviderMode(e.target.value as ProviderMode)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1.5 text-xs font-semibold"
              title="Strict Exchange locks data/candles/TradingView mapping strictly to the chosen exchange; Auto Fallback switches all metadata atomically if primary drops"
            >
              <option value="STRICT_EXCHANGE">Strict Exchange</option>
              <option value="AUTO_FALLBACK">Auto Fallback</option>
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

      {/* Synchronized Instrument Quote + Reference Methodology + TradingView Parity Panel */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        <Panel
          className="lg:col-span-2"
          title={
            canonicalInstrument
              ? `${canonicalInstrument.symbol} — ${canonicalInstrument.name}`
              : selectedInstrumentId
          }
          subtitle={
            canonicalInstrument
              ? `Selected: ${requestedExchange} · Active: ${activeExchange} (${providerMode === 'STRICT_EXCHANGE' ? 'Strict' : 'Auto Fallback'}) · TV: ${tradingViewSymbol}`
              : 'Loading canonical metadata'
          }
          right={
            <div className="flex items-center gap-2">
              {tradingViewSymbol && (
                <a
                  href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tradingViewSymbol)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] text-cyan-300 hover:border-cyan-500/40"
                >
                  TradingView ↗
                </a>
              )}
              <FreshnessBadge freshness={quoteFreshness} />
            </div>
          }
        >
          {quote && displayedChange && canonicalInstrument ? (
            <div className="space-y-2">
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
                    {quote.ltp.toLocaleString('en-US', {
                      minimumFractionDigits: canonicalInstrument.pricePrecision ?? 2,
                      maximumFractionDigits: canonicalInstrument.pricePrecision ?? 4,
                    })}{' '}
                    <span className="text-sm font-normal text-[var(--text-secondary)]">
                      {quote.currency}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Source: {quote.provider} ({quote.priceType ?? 'LAST_TRADE'}) · Event:{' '}
                    {quote.timestampUtc.slice(11, 23)} UTC
                  </p>
                </div>
                <div className="text-right font-mono text-xs tabular-nums">
                  {displayedChange.absoluteChange !== null &&
                  displayedChange.percentChange !== null ? (
                    <div
                      className={
                        displayedChange.absoluteChange >= 0
                          ? 'font-bold text-emerald-400'
                          : 'font-bold text-red-400'
                      }
                    >
                      {displayedChange.absoluteChange >= 0 ? '+' : ''}
                      {displayedChange.absoluteChange} ({displayedChange.percentChange}%)
                    </div>
                  ) : (
                    <div className="font-bold text-[var(--text-secondary)]">N/A</div>
                  )}
                  <div className="text-[var(--text-secondary)]">
                    {displayedChange.periodLabel}:{' '}
                    {displayedChange.periodHigh > 0 ? displayedChange.periodHigh : 'N/A'} /{' '}
                    {displayedChange.periodLow > 0 ? displayedChange.periodLow : 'N/A'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-1.5 text-[10px] text-[var(--text-secondary)]">
                <span>
                  Basis: <strong>{displayedChange.referenceLabel}</strong> (Ref:{' '}
                  <span className="font-mono">{displayedChange.referencePrice ?? 'N/A'}</span>)
                </span>
                <div className="flex gap-1">
                  {canonicalInstrument.region === 'CRYPTO' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setChangeBasis('ROLLING_24H')}
                        className={`rounded border px-1.5 py-0.5 ${
                          changeBasis === 'ROLLING_24H'
                            ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        24H Change
                      </button>
                      <button
                        type="button"
                        onClick={() => setChangeBasis('DAILY_CANDLE_UTC')}
                        className={`rounded border px-1.5 py-0.5 ${
                          changeBasis === 'DAILY_CANDLE_UTC'
                            ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        Daily (UTC)
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1 text-xs">
              <div className="font-bold text-amber-400">{quoteFreshness}</div>
              <p className="text-[var(--text-secondary)]">
                {quoteError ??
                  `Connecting to authorized ${activeExchange} feed for ${canonicalInstrument?.symbol ?? selectedInstrumentId}...`}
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
              <span>Selected / Active</span>
              <span className="font-mono">
                {telemetry.requestedExchange || requestedExchange} / <strong>{telemetry.exchange}</strong>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Proc / P50 / P95</span>
              <span className="font-mono">
                {formatLatencyMs(telemetry.processingLatencyMs)} /{' '}
                {formatLatencyMs(telemetry.medianProcessingLatencyMs)} /{' '}
                {formatLatencyMs(telemetry.p95ProcessingLatencyMs)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Rate / Event Age</span>
              <span className="font-mono">
                {telemetry.eventsPerSecond}/s · {formatLatencyMs(telemetry.exchangeAgeMs)}
              </span>
            </div>
            {session && (
              <p className="text-[10px] text-[var(--text-secondary)]">
                Session: {session.phase} · {session.nextChangeLabel}
              </p>
            )}
            {(telemetry.fallbackActive || telemetry.error) && (
              <p className="text-[10px] text-amber-300">
                {telemetry.fallbackReason ?? telemetry.error}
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
                  <span
                    className={
                      b.status === 'CONNECTED'
                        ? 'text-emerald-400 font-bold'
                        : 'text-amber-400 font-bold'
                    }
                  >
                    {b.status === 'CONNECTED'
                      ? `₹${b.availableFundsInr.toLocaleString('en-IN')}`
                      : 'NOT_CONNECTED'}
                  </span>
                </div>
              ))
            )}
            <p className="text-[10px] text-[var(--text-muted)]">
              Real-money execution locked (`LIVE_TRADING_ENABLED=false`).
            </p>
          </div>
        </Panel>
      </div>

      {/* Main Incremental Chart + Real-Time Global Watchlist */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          className={watchlistOpen ? 'xl:col-span-8' : 'xl:col-span-12'}
          title={`${canonicalInstrument?.symbol ?? selectedInstrumentId} (${timeframe})`}
          subtitle={`Exchange: ${activeExchange} · Data Source: ${candleProvider}`}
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
                {candleError ??
                  `No authorized candle provider available for ${canonicalInstrument?.symbol ?? selectedInstrumentId}.`}
              </p>
            </div>
          ) : (
            <CandlestickChart
              seriesKey={`${selectedInstrumentId}:${activeExchange}:${timeframe}`}
              candles={candles}
              indicators={indicators}
              overlays={
                analysis && analysis.instrumentId === selectedInstrumentId ? analysis.overlays : []
              }
              drawings={drawings}
              visibility={overlaysVisible}
              stopLevel={
                analysis && analysis.instrumentId === selectedInstrumentId
                  ? analysis.stopLossLevel
                  : null
              }
              targetLevel={
                analysis && analysis.instrumentId === selectedInstrumentId
                  ? analysis.targetLevels?.[0] ?? null
                  : null
              }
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

      {/* Synchronized Multi-Asset Signal Engine Analysis */}
      <Panel
        title={`Quantitative Signal Analysis — ${canonicalInstrument?.symbol ?? selectedInstrumentId}`}
        subtitle={
          analysis?.isAnalysisOnly
            ? 'Analysis Only (No connected broker executes this international instrument)'
            : 'Requires verified option-chain & risk approval before execution'
        }
        right={
          analysis &&
          analysis.instrumentId === selectedInstrumentId && (
            <div className="flex items-center gap-2">
              <DirectionBadge direction={analysis.direction} />
              <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-xs font-bold text-cyan-300">
                {telemetry.isStale ? 'NO_TRADE (STALE)' : analysis.state}
              </span>
            </div>
          )
        }
      >
        {!analysis || analysis.instrumentId !== selectedInstrumentId ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div className="space-y-1">
              <div className="text-[var(--text-secondary)]">Setup Lifecycle & Entry</div>
              <div>
                Lifecycle: <strong>{telemetry.isStale ? 'NO_SETUP' : analysis.setupLifecycle}</strong>{' '}
                · HTF ({analysis.higherTimeframe}): <strong>{analysis.higherTimeframeBias}</strong>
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
