'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createChart, ColorType, IChartApi, Time } from 'lightweight-charts';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Candle, ChartOverlayLevel } from '@liquidity-intelligence/shared-types';

interface IndicatorSeriesProps {
  ema9?: (number | null)[];
  ema21?: (number | null)[];
  ema50?: (number | null)[];
  vwap?: (number | null)[];
  vwapAvailable?: boolean;
}

export interface OverlayVisibility {
  ema9: boolean;
  ema21: boolean;
  ema50: boolean;
  vwap: boolean;
  levels: boolean;
  sweepsCisd?: boolean;
  blocksFvg?: boolean;
}

export function CandlestickChart({
  candles,
  indicators,
  overlays = [],
  visibility,
  entryLevel,
  stopLevel,
  targetLevel,
  height = 420,
}: {
  candles: Candle[];
  indicators?: IndicatorSeriesProps;
  overlays?: ChartOverlayLevel[];
  visibility: OverlayVisibility;
  entryLevel?: number | null;
  stopLevel?: number | null;
  targetLevel?: number | null;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [fullScreen, setFullScreen] = useState(false);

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

    const chartHeight = fullScreen ? Math.max(520, window.innerHeight - 130) : height;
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
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
        timeVisible: true,
        secondsVisible: false,
      },
    });
    chartRef.current = chart;

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
    });

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    const addOverlayLine = (
      values: (number | null)[] | undefined,
      color: string,
      title: string,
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
        lineWidth: 2,
        title,
        priceLineVisible: false,
      });
      series.setData(lineData);
    };

    if (visibility.ema9) addOverlayLine(indicators?.ema9, '#06b6d4', 'EMA 9');
    if (visibility.ema21) addOverlayLine(indicators?.ema21, '#f59e0b', 'EMA 21');
    if (visibility.ema50) addOverlayLine(indicators?.ema50, '#a855f7', 'EMA 50');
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

    for (const lvl of filteredOverlays.slice(0, 14)) {
      candleSeries.createPriceLine({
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

    if (entryLevel) {
      candleSeries.createPriceLine({
        price: entryLevel,
        color: '#06b6d4',
        lineWidth: 2,
        lineStyle: 0,
        axisLabelVisible: true,
        title: 'ENTRY',
      });
    }
    if (stopLevel) {
      candleSeries.createPriceLine({
        price: stopLevel,
        color: '#ef4444',
        lineWidth: 2,
        lineStyle: 2,
        axisLabelVisible: true,
        title: 'STOP LOSS',
      });
    }
    if (targetLevel) {
      candleSeries.createPriceLine({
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
  }, [candles, indicators, overlays, visibility, entryLevel, stopLevel, targetLevel, height, fullScreen]);

  return (
    <div
      className={
        fullScreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#070b12] p-4'
          : 'relative w-full'
      }
    >
      <div className="mb-2 flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span>
          {indicators?.vwapAvailable === false && visibility.vwap
            ? 'VWAP omitted (spot index feed lacks traded volume)'
            : 'TradingView Lightweight Charts • Closed-candle evaluation'}
        </span>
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
        style={{ minHeight: fullScreen ? '75dvh' : `${height}px` }}
      />
    </div>
  );
}
