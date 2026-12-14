'use client';

import React, { useEffect, useState } from 'react';
import { Panel } from '@/components/StatusBadges';

interface ProviderStatusItem {
  providerId: string;
  name: string;
  regions: string[];
  status: string;
  requiresApiKey: boolean;
  configured: boolean;
  lastSuccessUtc: string | null;
  lastError: string | null;
  latencyMs: number | null;
}

interface HealthPayload {
  status: string;
  timestampUtc: string;
  demoMode: boolean;
  authSecretConfigured: boolean;
  liveTradingEnabled: boolean;
  emergencyKillSwitch: boolean;
  activeExecutionBroker: string;
  activeMarketDataProvider: string;
  executionMode: string;
  streamState: string;
  backendService: string;
  supabaseConfigured: boolean;
  aiConfigured: boolean;
  youtubeApiConfigured: boolean;
  marketSession: {
    phase: string;
    istTimeFormatted: string;
    note: string;
  };
  marketDataProviders: ProviderStatusItem[];
  pineStrategies: Record<
    string,
    {
      displayName: string;
      author: string;
      expectedPath: string;
      status: string;
      message: string;
    }
  >;
}

export default function SystemHealthPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealth(d));
  }, []);

  const badgeClass = (s: string) => {
    if (s === 'CONNECTED' || s === 'REACHABLE' || s === 'READY' || s === 'OK') return 'text-emerald-400';
    if (s === 'NOT_CONFIGURED' || s === 'UNCONFIGURED_OR_OFFLINE') return 'text-amber-400';
    return 'text-red-400';
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">System Health & Global Provider Diagnostics</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Honest readiness across Next.js API, FastAPI persistent worker, Supabase, market data feeds, brokers, YouTube metadata, AI provider, and Pine sources.
        </p>
      </div>

      {health && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Core Platform Services">
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span>Next.js API</span><strong className="text-emerald-400">{health.status}</strong></div>
              <div className="flex justify-between"><span>App Auth Secret</span><strong className={health.authSecretConfigured ? 'text-emerald-400' : 'text-amber-400'}>{health.authSecretConfigured ? 'CONFIGURED' : 'EPHEMERAL / SET APP_AUTH_SECRET'}</strong></div>
              <div className="flex justify-between"><span>Persistent FastAPI Worker (Render)</span><strong className={badgeClass(health.backendService)}>{health.backendService}</strong></div>
              <div className="flex justify-between"><span>Supabase PostgreSQL</span><strong className={health.supabaseConfigured ? 'text-emerald-400' : 'text-amber-400'}>{health.supabaseConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED'}</strong></div>
              <div className="flex justify-between"><span>YouTube Data API v3</span><strong className={health.youtubeApiConfigured ? 'text-emerald-400' : 'text-amber-400'}>{health.youtubeApiConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED (oEmbed Only)'}</strong></div>
              <div className="flex justify-between"><span>AI Provider (OpenAI-Compatible)</span><strong className={health.aiConfigured ? 'text-emerald-400' : 'text-amber-400'}>{health.aiConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED (Deterministic Tools)'}</strong></div>
              <div className="flex justify-between"><span>Live Execution Kill Switch</span><strong className="text-amber-400">{health.liveTradingEnabled ? 'UNLOCKED' : 'LOCKED (SAFE)'}</strong></div>
              <div className="flex justify-between"><span>Indian Session (IST)</span><strong>{health.marketSession.phase} ({health.marketSession.istTimeFormatted})</strong></div>
            </div>
          </Panel>

          <Panel title="Global Market Data & Broker Providers">
            <div className="space-y-2 text-xs">
              {health.marketDataProviders?.map((p) => (
                <div key={p.providerId} className="terminal-panel-elevated rounded-lg p-2 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <strong>{p.name}</strong>
                    <span className={`font-bold ${badgeClass(p.status)}`}>{p.status}</span>
                  </div>
                  <div className="flex flex-wrap justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Regions: {p.regions.join(', ')}</span>
                    <span>{p.latencyMs ? `${p.latencyMs}ms` : p.requiresApiKey ? 'API Key Required' : 'Public Free Feed'}</span>
                  </div>
                  {p.lastError && <p className="text-[11px] text-amber-300">{p.lastError}</p>}
                </div>
              ))}
            </div>
          </Panel>

          <Panel className="lg:col-span-2" title="Original Pine Script Strategy Sources">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
              {Object.values(health.pineStrategies).map((p) => (
                <div key={p.expectedPath} className="terminal-panel-elevated rounded-lg p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <strong>{p.displayName} ({p.author})</strong>
                    <span className={p.status === 'READY' ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                      {p.status}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[var(--text-secondary)]">{p.expectedPath}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">{p.message}</p>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
