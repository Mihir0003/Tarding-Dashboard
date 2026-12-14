'use client';

import React, { useEffect, useState } from 'react';
import {
  GlobalInstrument,
  GlobalQuote,
  MarketSessionSchedule,
} from '@liquidity-intelligence/shared-types';
import { FreshnessBadge, Panel } from '@/components/StatusBadges';

interface BenchmarkRow {
  instrument: GlobalInstrument;
  session: MarketSessionSchedule;
  ok: boolean;
  statusCode: string;
  quote: GlobalQuote | null;
  error: string | null;
}

interface NewsItem {
  id: number;
  headline: string;
  source: string;
  url: string;
  datetime: number;
}

export default function MarketIntelligencePage() {
  const [benchmarks, setBenchmarks] = useState<BenchmarkRow[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [newsStatus, setNewsStatus] = useState<string>('LOADING');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/market-intelligence')
      .then((r) => r.json())
      .then((d) => {
        setBenchmarks(d.benchmarks ?? []);
        setNews(d.news ?? []);
        setNewsStatus(d.newsStatus ?? 'NOT_CONFIGURED');
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Global Market Intelligence</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Live & delayed global benchmarks, exchange schedules, and authorized financial news. Missing provider credentials display DATA_UNAVAILABLE — zero fabricated quotes or headlines.
        </p>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--text-secondary)]">Fetching global market providers...</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {benchmarks.map((row) => (
            <Panel
              key={row.instrument.id}
              title={`${row.instrument.symbol} · ${row.instrument.name}`}
              subtitle={`${row.instrument.exchange} · ${row.instrument.currency}`}
              right={
                <FreshnessBadge
                  freshness={
                    row.quote
                      ? row.quote.freshness
                      : row.statusCode === 'AUTHENTICATION_REQUIRED'
                        ? 'AUTHENTICATION_REQUIRED'
                        : 'DATA_UNAVAILABLE'
                  }
                />
              }
            >
              {row.quote ? (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-baseline justify-between">
                    <span className="font-mono text-base font-bold tabular-nums">
                      {row.quote.ltp.toLocaleString('en-US', { maximumFractionDigits: 4 })} {row.instrument.currency}
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        row.quote.change >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {row.quote.change >= 0 ? '+' : ''}
                      {row.quote.changePct}%
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Provider: {row.quote.provider} ({row.quote.isDelayed ? 'Delayed' : 'Live'})
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Session: {row.session.phase} · Updated {row.quote.timestampUtc.slice(11, 19)} UTC
                  </div>
                </div>
              ) : (
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-amber-400">{row.statusCode}</div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {row.error ?? 'Authorized provider credentials required.'}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Exchange status: {row.session.phase} ({row.session.nextChangeLabel})
                  </p>
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}

      <Panel
        title="Authorized Financial News & Macro Headlines"
        subtitle={
          newsStatus === 'CONNECTED'
            ? 'Live headlines via Finnhub API'
            : 'Configure FINNHUB_API_KEY in server environment to enable authorized financial headlines'
        }
      >
        {news.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            {newsStatus === 'NOT_CONFIGURED'
              ? 'AUTHENTICATION_REQUIRED: FINNHUB_API_KEY not configured. Fake news headlines are disabled.'
              : 'No headlines returned from authorized news feed.'}
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            {news.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] p-2.5 hover:border-cyan-500/40"
              >
                <div className="font-semibold text-[var(--text-primary)]">{item.headline}</div>
                <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                  {item.source} · {new Date(item.datetime * 1000).toISOString().slice(0, 16)} UTC
                </div>
              </a>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
