'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createChart, ColorType, IChartApi, Time } from 'lightweight-charts';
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

export function CandlestickChart({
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
}: {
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
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [fullScreen, setFullScreen] = useState(false);
  const [internalMode, setInternalMode] = useState<ChartStyleMode>(chartMode);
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

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const chartHeight = fullScreen ? Math.max(540, window.innerHeight - 140) : height;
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
        ? chart.addBarSeries({
            upColor: '#10b981',
            downColor: '#ef4444',
          })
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

    if (activeMode === 'LINE' || activeMode === 'AREA') {
      mainSeries.setData(candles.map((c) => ({ time: c.time as Time, value: c.close })));
    } else {
      mainSeries.setData(
        candles.map((c) => ({
          time: c.time as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
    }

    const hasVolume = candles.some((c) => c.volume !== null && c.volume > 0);
    if ((visibility.volume ?? true) && hasVolume) {
      const volSeries = chart.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: 'vol',
      });
      chart.priceScale('vol').applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
      });
      volSeries.setData(
        candles.map((c) => ({
          time: c.time as Time,
          value: c.volume ?? 0,
          color: c.close >= c.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
        })),
      );
    }

    const addOverlayLine = (
      values: (number | null)[] | undefined,
      color: string,
      title: string,
      lineWidth: 1 | 2 = 2,
    ) => {
      if (!values) return;
      const lineData = candles
        .map((c, idx) =>
          values[idx] !== null && values[idx] !== undefined
            ? { time: c.time as Time, value: values[idx] as number }
            : null,
        )
        .filter((pt): pt is { time: Time; value: number } => pt !== null);

      if (lineData.length === 0) return;
      const series = chart.addLineSeries({
        color,
        lineWidth,
        title,
        priceLineVisible: false,
      });
      series.setData(lineData);
    };

    if (visibility.ema9) addOverlayLine(indicators?.ema9, '#06b6d4', 'EMA 9');
    if (visibility.ema21) addOverlayLine(indicators?.ema21, '#f59e0b', 'EMA 21');
    if (visibility.ema50) addOverlayLine(indicators?.ema50, '#a855f7', 'EMA 50');
    if (visibility.sma20) addOverlayLine(indicators?.sma20, '#38bdf8', 'SMA 20', 1);
    if (visibility.supertrend) addOverlayLine(indicators?.supertrend, '#22c55e', 'Supertrend', 1);
    if (visibility.bollinger && indicators?.bollinger) {
      addOverlayLine(indicators.bollinger.upper, 'rgba(148,163,184,0.65)', 'BB Upper', 1);
      addOverlayLine(indicators.bollinger.lower, 'rgba(148,163,184,0.65)', 'BB Lower', 1);
    }
    if (visibility.vwap && indicators?.vwapAvailable) {
      addOverlayLine(indicators?.vwap, '#ec4899', 'VWAP');
    }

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
      mainSeries.createPriceLine({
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
      });
    }

    for (const d of drawings.slice(0, 12)) {
      mainSeries.createPriceLine({
        price: d.price,
        color: d.color || '#38bdf8',
        lineWidth: 1,
        lineStyle: d.kind === 'STOP_LOSS' || d.kind === 'TARGET' ? 2 : 0,
        axisLabelVisible: true,
        title: d.label,
      });
    }

    if (entryLevel) {
      mainSeries.createPriceLine({
        price: entryLevel,
        color: '#06b6d4',
        lineWidth: 2,
        lineStyle: 0,
        axisLabelVisible: true,
        title: 'ENTRY',
      });
    }
    if (stopLevel) {
      mainSeries.createPriceLine({
        price: stopLevel,
        color: '#ef4444',
        lineWidth: 2,
        lineStyle: 2,
        axisLabelVisible: true,
        title: 'STOP LOSS',
      });
    }
    if (targetLevel) {
      mainSeries.createPriceLine({
        price: targetLevel,
        color: '#10b981',
        lineWidth: 2,
        lineStyle: 2,
        axisLabelVisible: true,
        title: 'TARGET 1',
      });
    }

    chart.timeScale().fitContent();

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
      chart.remove();
      chartRef.current = null;
    };
  }, [
    candles,
    indicators,
    overlays,
    drawings,
    visibility,
    entryLevel,
    stopLevel,
    targetLevel,
    height,
    fullScreen,
    activeMode,
  ]);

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
          <span className="ml-1 text-[11px]">
            {indicators?.vwapAvailable === false && visibility.vwap
              ? 'VWAP omitted (no exchange volume)'
              : 'Closed-candle evaluation'}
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
        </div>
      )}
    </div>
  );
}
