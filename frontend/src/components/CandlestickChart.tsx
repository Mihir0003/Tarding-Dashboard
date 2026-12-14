'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ColorType,
  createChart,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  Time,
} from 'lightweight-charts';
import { Maximize2, Minimize2 } from 'lucide-react';
import {
  Candle,
  ChartDrawing,
  ChartOverlayLevel,
} from '@liquidity-intelligence/shared-types';

export type ChartStyleMode = 'CANDLES' | 'BARS' | 'LINE' | 'AREA';

export interface IndicatorSeriesProps {
  ema9?: (number | null)[];
  ema21?: (number | null)[];
  ema50?: (number | null)[];
  sma20?: (number | null)[];
  bollinger?: {
    upper: (number | null)[];
    middle: (number | null)[];
    lower: (number | null)[];
  };
  supertrend?: (number | null)[];
  vwap?: (number | null)[];
  vwapAvailable?: boolean;
  rsi14?: (number | null)[];
  macd?: {
    macdLine: (number | null)[];
    signalLine: (number | null)[];
    histogram: (number | null)[];
  };
}

export interface OverlayVisibility {
  ema9: boolean;
  ema21: boolean;
  ema50: boolean;
  vwap: boolean;
  levels: boolean;
  sma20?: boolean;
  bollinger?: boolean;
  supertrend?: boolean;
  volume?: boolean;
  sweepsCisd?: boolean;
  blocksFvg?: boolean;
}

type AnyMainSeries =
  | ISeriesApi<'Candlestick'>
  | ISeriesApi<'Bar'>
  | ISeriesApi<'Line'>
  | ISeriesApi<'Area'>;

function toSeriesPoint(c: Candle, mode: ChartStyleMode) {
  if (mode === 'LINE' || mode === 'AREA') {
    return { time: c.time as Time, value: c.close };
  }
  return {
    time: c.time as Time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  };
}

export function CandlestickChart({
  seriesKey = 'default',
  candles,
  indicators,
  overlays = [],
  drawings = [],
  visibility,
  entryLevel,
  stopLevel,
  targetLevel,
  height = 440,
  chartMode = 'CANDLES',
  onChartModeChange,
  timeframeSeconds = 900,
}: {
  seriesKey?: string;
  candles: Candle[];
  indicators?: IndicatorSeriesProps;
  overlays?: ChartOverlayLevel[];
  drawings?: ChartDrawing[];
  visibility: OverlayVisibility;
  entryLevel?: number | null;
  stopLevel?: number | null;
  targetLevel?: number | null;
  height?: number;
  chartMode?: ChartStyleMode;
  onChartModeChange?: (mode: ChartStyleMode) => void;
  timeframeSeconds?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<AnyMainSeries | null>(null);
  const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const lineSeriesRefs = useRef<Record<string, ISeriesApi<'Line'> | null>>({});
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastSyncRef = useRef<{
    seriesKey: string;
    mode: ChartStyleMode;
    firstTime: number | null;
    length: number;
  }>({ seriesKey: '', mode: 'CANDLES', firstTime: null, length: 0 });

  const [fullScreen, setFullScreen] = useState(false);
  const [internalMode, setInternalMode] = useState<ChartStyleMode>(chartMode);
  const [countdownText, setCountdownText] = useState<string>('--:--');
  const activeMode = onChartModeChange ? chartMode : internalMode;

  const setMode = (m: ChartStyleMode) => {
    if (onChartModeChange) onChartModeChange(m);
    else setInternalMode(m);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullScreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Live candle close countdown timer
  useEffect(() => {
    const updateCountdown = () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const rem = timeframeSeconds - (nowSec % timeframeSeconds);
      if (rem >= 3600) {
        const h = Math.floor(rem / 3600);
        const m = Math.floor((rem % 3600) / 60);
        setCountdownText(`${h}h ${String(m).padStart(2, '0')}m`);
      } else {
        const m = Math.floor(rem / 60);
        const s = rem % 60;
        setCountdownText(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
      }
    };
    updateCountdown();
    const id = setInterval(updateCountdown, 1000);
    return () => clearInterval(id);
  }, [timeframeSeconds]);

  // Effect 1: Initialize chart only when layout/mode changes (not on incoming ticks)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chartHeight = fullScreen ? Math.max(540, window.innerHeight - 160) : height;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0b121e' },
        textColor: '#94a3b8',
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.08)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.08)' },
      },
      crosshair: { mode: 0 },
      handleScale: {
        pinch: true,
        axisPressedMouseMove: true,
      },
      handleScroll: {
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.16)' },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
        timeVisible: true,
        secondsVisible: false,
      },
    });
    chartRef.current = chart;

    const mainSeries =
      activeMode === 'BARS'
        ? chart.addBarSeries({ upColor: '#10b981', downColor: '#ef4444' })
        : activeMode === 'LINE'
          ? chart.addLineSeries({ color: '#06b6d4', lineWidth: 2 })
          : activeMode === 'AREA'
            ? chart.addAreaSeries({
                lineColor: '#06b6d4',
                topColor: 'rgba(6, 182, 212, 0.3)',
                bottomColor: 'rgba(6, 182, 212, 0.02)',
              })
            : chart.addCandlestickSeries({
                upColor: '#10b981',
                downColor: '#ef4444',
                borderVisible: false,
                wickUpColor: '#10b981',
                wickDownColor: '#ef4444',
              });
    mainSeriesRef.current = mainSeries;

    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
    });
    chart.priceScale('vol').applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });
    volSeriesRef.current = volSeries;

    lineSeriesRefs.current = {
      ema9: chart.addLineSeries({ color: '#06b6d4', lineWidth: 2, title: 'EMA 9', priceLineVisible: false }),
      ema21: chart.addLineSeries({ color: '#f59e0b', lineWidth: 2, title: 'EMA 21', priceLineVisible: false }),
      ema50: chart.addLineSeries({ color: '#a855f7', lineWidth: 2, title: 'EMA 50', priceLineVisible: false }),
      sma20: chart.addLineSeries({ color: '#38bdf8', lineWidth: 1, title: 'SMA 20', priceLineVisible: false }),
      supertrend: chart.addLineSeries({ color: '#22c55e', lineWidth: 1, title: 'Supertrend', priceLineVisible: false }),
      bbUpper: chart.addLineSeries({ color: 'rgba(148,163,184,0.6)', lineWidth: 1, title: 'BB Upper', priceLineVisible: false }),
      bbLower: chart.addLineSeries({ color: 'rgba(148,163,184,0.6)', lineWidth: 1, title: 'BB Lower', priceLineVisible: false }),
      vwap: chart.addLineSeries({ color: '#ec4899', lineWidth: 2, title: 'VWAP', priceLineVisible: false }),
    };

    lastSyncRef.current = { seriesKey: '', mode: activeMode, firstTime: null, length: 0 };

    const observer = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: containerRef.current.clientWidth,
        });
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      priceLinesRef.current = [];
      lineSeriesRefs.current = {};
      volSeriesRef.current = null;
      mainSeriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, [height, fullScreen, activeMode]);

  // Effect 2: Incremental update() on live ticks vs full setData() only on instrument/TF switch
  useEffect(() => {
    const main = mainSeriesRef.current;
    const chart = chartRef.current;
    if (!main || !chart || candles.length === 0) return;

    const firstTime = candles[0]?.time ?? null;
    const prev = lastSyncRef.current;
    const canIncrementalUpdate =
      prev.seriesKey === seriesKey &&
      prev.mode === activeMode &&
      prev.firstTime === firstTime &&
      prev.length > 0 &&
      (candles.length === prev.length || candles.length === prev.length + 1);

    if (canIncrementalUpdate) {
      const latest = candles[candles.length - 1];
      if (activeMode === 'LINE' || activeMode === 'AREA') {
        (main as ISeriesApi<'Line'>).update({ time: latest.time as Time, value: latest.close });
      } else {
        (main as ISeriesApi<'Candlestick'>).update({
          time: latest.time as Time,
          open: latest.open,
          high: latest.high,
          low: latest.low,
          close: latest.close,
        });
      }
      if (volSeriesRef.current && (visibility.volume ?? true) && latest.volume !== null) {
        volSeriesRef.current.update({
          time: latest.time as Time,
          value: latest.volume,
          color: latest.close >= latest.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
        });
      }
    } else {
      const mapped = candles.map((c) => toSeriesPoint(c, activeMode));
      if (activeMode === 'LINE' || activeMode === 'AREA') {
        (main as ISeriesApi<'Line'>).setData(mapped as Array<{ time: Time; value: number }>);
      } else {
        (main as ISeriesApi<'Candlestick'>).setData(
          mapped as Array<{ time: Time; open: number; high: number; low: number; close: number }>,
        );
      }
      const hasVol = candles.some((c) => c.volume !== null && c.volume > 0);
      if (volSeriesRef.current) {
        volSeriesRef.current.setData(
          (visibility.volume ?? true) && hasVol
            ? candles.map((c) => ({
                time: c.time as Time,
                value: c.volume ?? 0,
                color: c.close >= c.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
              }))
            : [],
        );
      }
      chart.timeScale().fitContent();
    }

    lastSyncRef.current = {
      seriesKey,
      mode: activeMode,
      firstTime,
      length: candles.length,
    };
  }, [candles, seriesKey, activeMode, visibility.volume]);

  // Effect 3: Update indicator line series & price levels without destroying chart
  useEffect(() => {
    const syncOverlay = (
      key: string,
      enabled: boolean,
      values: (number | null)[] | undefined,
    ) => {
      const s = lineSeriesRefs.current[key];
      if (!s) return;
      if (!enabled || !values) {
        s.setData([]);
        return;
      }
      const pts = candles
        .map((c, idx) =>
          values[idx] !== null && values[idx] !== undefined
            ? { time: c.time as Time, value: values[idx] as number }
            : null,
        )
        .filter((pt): pt is { time: Time; value: number } => pt !== null);
      s.setData(pts);
    };

    syncOverlay('ema9', visibility.ema9, indicators?.ema9);
    syncOverlay('ema21', visibility.ema21, indicators?.ema21);
    syncOverlay('ema50', visibility.ema50, indicators?.ema50);
    syncOverlay('sma20', Boolean(visibility.sma20), indicators?.sma20);
    syncOverlay('supertrend', Boolean(visibility.supertrend), indicators?.supertrend);
    syncOverlay('bbUpper', Boolean(visibility.bollinger), indicators?.bollinger?.upper);
    syncOverlay('bbLower', Boolean(visibility.bollinger), indicators?.bollinger?.lower);
    syncOverlay('vwap', Boolean(visibility.vwap && indicators?.vwapAvailable), indicators?.vwap);

    const main = mainSeriesRef.current;
    if (!main) return;
    for (const pl of priceLinesRef.current) {
      try {
        main.removePriceLine(pl);
      } catch {
        // Ignore already removed lines
      }
    }
    priceLinesRef.current = [];

    const showSweepsCisd = visibility.sweepsCisd ?? visibility.levels;
    const showBlocksFvg = visibility.blocksFvg ?? visibility.levels;
    const filteredOverlays = overlays.filter((lvl) => {
      if (lvl.kind === 'LIQUIDITY_SWEEP' || lvl.kind === 'CISD') return showSweepsCisd;
      if (
        lvl.kind === 'ORDER_BLOCK' ||
        lvl.kind === 'BREAKER_BLOCK' ||
        lvl.kind === 'FVG' ||
        lvl.kind === 'IFVG'
      ) {
        return showBlocksFvg;
      }
      return visibility.levels;
    });

    for (const lvl of filteredOverlays.slice(0, 10)) {
      priceLinesRef.current.push(
        main.createPriceLine({
          price: lvl.price,
          color:
            lvl.bias === 'BULLISH'
              ? 'rgba(16, 185, 129, 0.55)'
              : lvl.bias === 'BEARISH'
                ? 'rgba(239, 68, 68, 0.55)'
                : 'rgba(6, 182, 212, 0.55)',
          lineWidth: 1,
          lineStyle: lvl.kind === 'CISD' || lvl.kind === 'LIQUIDITY_SWEEP' ? 0 : 2,
          axisLabelVisible: true,
          title: lvl.label,
        }),
      );
    }

    for (const d of drawings.slice(0, 12)) {
      priceLinesRef.current.push(
        main.createPriceLine({
          price: d.price,
          color: d.color || '#38bdf8',
          lineWidth: 1,
          lineStyle: d.kind === 'STOP_LOSS' || d.kind === 'TARGET' ? 2 : 0,
          axisLabelVisible: true,
          title: d.label,
        }),
      );
    }

    if (entryLevel) {
      priceLinesRef.current.push(
        main.createPriceLine({
          price: entryLevel,
          color: '#06b6d4',
          lineWidth: 2,
          lineStyle: 0,
          axisLabelVisible: true,
          title: 'ENTRY',
        }),
      );
    }
    if (stopLevel) {
      priceLinesRef.current.push(
        main.createPriceLine({
          price: stopLevel,
          color: '#ef4444',
          lineWidth: 2,
          lineStyle: 2,
          axisLabelVisible: true,
          title: 'STOP LOSS',
        }),
      );
    }
    if (targetLevel) {
      priceLinesRef.current.push(
        main.createPriceLine({
          price: targetLevel,
          color: '#10b981',
          lineWidth: 2,
          lineStyle: 2,
          axisLabelVisible: true,
          title: 'TARGET 1',
        }),
      );
    }
  }, [candles, indicators, overlays, drawings, visibility, entryLevel, stopLevel, targetLevel, activeMode]);

  const latestBar = candles[candles.length - 1];
  const lastRsi = indicators?.rsi14?.[indicators.rsi14.length - 1] ?? null;
  const lastMacd = indicators?.macd?.macdLine?.[indicators.macd.macdLine.length - 1] ?? null;
  const lastSignal = indicators?.macd?.signalLine?.[indicators.macd.signalLine.length - 1] ?? null;

  return (
    <div
      className={
        fullScreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#070b12] p-4'
          : 'relative w-full'
      }
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['CANDLES', 'BARS', 'LINE', 'AREA'] as ChartStyleMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                activeMode === m
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                  : 'border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              {m}
            </button>
          ))}
          {latestBar && (
            <span className="ml-1 font-mono text-[11px] tabular-nums text-[var(--text-primary)]">
              O:{latestBar.open} H:{latestBar.high} L:{latestBar.low} C:{latestBar.close}
            </span>
          )}
          <span className="ml-1 rounded bg-[var(--bg-panel-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
            Next Bar: {countdownText}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setFullScreen((f) => !f)}
          aria-label={fullScreen ? 'Exit full screen chart' : 'Full screen chart'}
          className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1 text-xs hover:text-[var(--text-primary)]"
        >
          {fullScreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          {fullScreen ? 'Exit Fullscreen' : 'Fullscreen'}
        </button>
      </div>

      <div
        ref={containerRef}
        className="w-full rounded-lg border border-[var(--border-subtle)] overflow-hidden"
        style={{ minHeight: fullScreen ? '72dvh' : `${height}px` }}
      />

      {(lastRsi !== null || lastMacd !== null) && (
        <div className="mt-2 flex flex-wrap items-center gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-3 py-1.5 text-[11px] tabular-nums">
          {lastRsi !== null && (
            <span>
              RSI(14):{' '}
              <strong className={lastRsi > 70 ? 'text-red-400' : lastRsi < 30 ? 'text-emerald-400' : 'text-cyan-300'}>
                {lastRsi.toFixed(1)}
              </strong>
            </span>
          )}
          {lastMacd !== null && (
            <span>
              MACD(12,26,9):{' '}
              <strong className="text-[var(--text-primary)]">
                {lastMacd.toFixed(2)} / {(lastSignal ?? 0).toFixed(2)}
              </strong>
            </span>
          )}
          <span className="text-[var(--text-muted)]">
            {indicators?.vwapAvailable === false && visibility.vwap
              ? 'VWAP omitted (spot feed lacks volume)'
              : 'Incremental tick update + closed-bar strategy'}
          </span>
        </div>
      )}
    </div>
  );
}
