import React from 'react';
import {
  DataFreshnessStatus,
  MarketDirection,
  SignalState,
} from '@liquidity-intelligence/shared-types';

export function FreshnessBadge({
  freshness,
  isSimulated,
}: {
  freshness: DataFreshnessStatus;
  isSimulated?: boolean;
}) {
  const styles: Record<DataFreshnessStatus, string> = {
    LIVE: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
    DELAYED: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
    HISTORICAL: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-400',
    MARKET_CLOSED: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
    STALE: 'border-red-500/40 bg-red-500/15 text-red-400',
    CONNECTING: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
    DISCONNECTED: 'border-red-500/40 bg-red-500/15 text-red-300',
    DATA_UNAVAILABLE: 'border-red-500/40 bg-red-500/15 text-red-400',
    AUTHENTICATION_REQUIRED: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    DEMO: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${styles[freshness]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {freshness}
      {isSimulated && freshness !== 'DEMO' ? ' • SIM' : ''}
    </span>
  );
}

export function DirectionBadge({ direction }: { direction: MarketDirection }) {
  const cls =
    direction === 'UP'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
      : direction === 'DOWN'
        ? 'border-red-500/40 bg-red-500/15 text-red-400'
        : 'border-amber-500/40 bg-amber-500/15 text-amber-400';
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold ${cls}`}>
      {direction}
    </span>
  );
}

export function SignalBadge({ state }: { state: SignalState }) {
  const isBull = state === 'STRONG_BUY_CE' || state === 'BUY_CE' || state === 'LONG_FUTURES';
  const isBear = state === 'STRONG_BUY_PE' || state === 'BUY_PE' || state === 'SHORT_FUTURES';
  const isWait = state === 'WAIT' || state === 'MOVE_STOP_TO_BREAKEVEN' || state === 'PARTIAL_EXIT';

  const cls = isBull
    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
    : isBear
      ? 'border-red-500/40 bg-red-500/15 text-red-400'
      : isWait
        ? 'border-amber-500/40 bg-amber-500/15 text-amber-400'
        : 'border-slate-500/40 bg-slate-500/15 text-slate-300';

  return (
    <span className={`inline-flex items-center rounded border px-2.5 py-0.5 text-xs font-bold ${cls}`}>
      {state.replace(/_/g, ' ')}
    </span>
  );
}

export function Panel({
  title,
  subtitle,
  right,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`terminal-panel rounded-xl p-4 ${className}`}>
      {(title || right) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
          <div className="min-w-0">
            {title && (
              <h2 className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="truncate text-xs text-[var(--text-secondary)]">{subtitle}</p>
            )}
          </div>
          {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-7 w-full rounded-md bg-slate-700/30"
        />
      ))}
    </div>
  );
}
