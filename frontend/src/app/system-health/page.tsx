'use client';

import React, { useEffect, useState } from 'react';
import { Panel } from '@/components/StatusBadges';

interface HealthPayload {
  status: string;
  timestampUtc: string;
  demoMode: boolean;
  liveTradingEnabled: boolean;
  emergencyKillSwitch: boolean;
  activeExecutionBroker: string;
  executionMode: string;
  streamState: string;
  backendService: string;
  supabaseConfigured: boolean;
  aiConfigured: boolean;
  marketSession: {
    phase: string;
    istTimeFormatted: string;
    note: string;
  };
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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">System Health & Diagnostics</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Honest runtime readiness across frontend API, FastAPI worker, database, AI provider, and Pine Script sources.
        </p>
      </div>

      {health && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Service & Integration Readiness">
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span>Frontend API Health</span><strong className="text-emerald-400">{health.status}</strong></div>
              <div className="flex justify-between"><span>Persistent FastAPI Backend</span><strong className={health.backendService === 'REACHABLE' ? 'text-emerald-400' : 'text-amber-400'}>{health.backendService}</strong></div>
              <div className="flex justify-between"><span>Supabase Database</span><strong className={health.supabaseConfigured ? 'text-emerald-400' : 'text-amber-400'}>{health.supabaseConfigured ? 'CONFIGURED' : 'DEMO / NOT SET'}</strong></div>
              <div className="flex justify-between"><span>AI Provider Key</span><strong className={health.aiConfigured ? 'text-emerald-400' : 'text-amber-400'}>{health.aiConfigured ? 'CONFIGURED' : 'DETERMINISTIC FALLBACK'}</strong></div>
              <div className="flex justify-between"><span>Live Execution Kill Switch</span><strong className="text-amber-400">{health.liveTradingEnabled ? 'UNLOCKED' : 'LOCKED (SAFE)'}</strong></div>
              <div className="flex justify-between"><span>Market Session (IST)</span><strong>{health.marketSession.phase} ({health.marketSession.istTimeFormatted})</strong></div>
            </div>
          </Panel>

          <Panel title="Original Pine Script Strategy Sources">
            <div className="space-y-3 text-xs">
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
