'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BrokerAccountSummary,
  BrokerConnectionStatus,
  BrokerId,
} from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';
import { SessionAuthBanner } from '@/components/SessionAuthBanner';

interface ComplianceChecklist {
  brokerAuthorized: boolean;
  staticIpSatisfied: boolean;
  marketSessionValid: boolean;
  instrumentVerified: boolean;
  availableFundsVerified: boolean;
  riskLimitsPassed: boolean;
  dailyLossLimitOk: boolean;
  quoteFresh: boolean;
  explicitOrderApproved: boolean;
  liveKillSwitchUnlocked: boolean;
  allPassed: boolean;
  blockers: string[];
}

interface BrokerCapabilitiesView {
  supportsLiveQuotes: boolean;
  supportsHistoricalCandles: boolean;
  supportsOptionChain: boolean;
  supportsNativeStopLoss: boolean;
  supportsTrailingStop: boolean;
  supportsOrderModify: boolean;
  supportsPartialExit: boolean;
  notes?: string;
}

interface BrokerFormState {
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  clientCode: string;
  mpin: string;
  totp: string;
  totpSecret: string;
  staticIp: string;
}

const EMPTY_FORM: BrokerFormState = {
  apiKey: '',
  apiSecret: '',
  accessToken: '',
  clientCode: '',
  mpin: '',
  totp: '',
  totpSecret: '',
  staticIp: '',
};

function isConnectedStatus(status: BrokerConnectionStatus): boolean {
  return (
    status === 'CONNECTED_TRADING' ||
    status === 'CONNECTED_READ_ONLY' ||
    status === 'CONNECTED'
  );
}

function statusBadgeClass(status: BrokerConnectionStatus): string {
  if (status === 'CONNECTED_TRADING') return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
  if (status === 'CONNECTED_READ_ONLY' || status === 'CONNECTED') {
    return 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40';
  }
  if (status === 'SESSION_EXPIRED' || status === 'CONNECTION_FAILED' || status === 'RATE_LIMITED') {
    return 'bg-red-500/15 text-red-300 border border-red-500/40';
  }
  return 'bg-amber-500/15 text-amber-300 border border-amber-500/40';
}

function BrokerLogo({ brokerId }: { brokerId: BrokerId }) {
  if (brokerId === 'groww') {
    return (
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 border border-emerald-500/40 font-mono text-[11px] font-bold text-emerald-300">
        GR
      </span>
    );
  }
  if (brokerId === 'angel_one') {
    return (
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 border border-cyan-500/40 font-mono text-[11px] font-bold text-cyan-300">
        A1
      </span>
    );
  }
  return (
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-500/20 border border-slate-500/40 font-mono text-[11px] font-bold text-slate-300">
      SIM
    </span>
  );
}

export default function BrokersPage() {
  const [brokers, setBrokers] = useState<BrokerAccountSummary[]>([]);
  const [activeBroker, setActiveBroker] = useState<BrokerId>('mock');
  const [activeDataProvider, setActiveDataProvider] = useState<BrokerId>('mock');
  const [compliance, setCompliance] = useState<Record<'groww' | 'angel_one', ComplianceChecklist> | null>(null);
  const [capabilities, setCapabilities] = useState<Record<BrokerId, BrokerCapabilitiesView> | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [connectingId, setConnectingId] = useState<BrokerId | null>(null);
  const [testingId, setTestingId] = useState<BrokerId | null>(null);
  const [openSetupId, setOpenSetupId] = useState<BrokerId | null>(null);
  const [openGuideId, setOpenGuideId] = useState<BrokerId | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [forms, setForms] = useState<Record<'groww' | 'angel_one', BrokerFormState>>({
    groww: { ...EMPTY_FORM },
    angel_one: { ...EMPTY_FORM },
  });

  const loadBrokers = useCallback(async () => {
    const res = await fetch('/api/brokers/status', { cache: 'no-store' });
    if (res.status === 401) {
      setAuthRequired(true);
      return;
    }
    if (res.ok) {
      setAuthRequired(false);
      const d = await res.json();
      setBrokers(d.brokers ?? []);
      setActiveBroker(d.activeExecutionBroker ?? 'mock');
      setActiveDataProvider(d.activeMarketDataProvider ?? 'mock');
      setCompliance(d.compliance ?? null);
      setCapabilities(d.capabilities ?? null);
    }
  }, []);

  useEffect(() => {
    void loadBrokers();
    const onResume = () => {
      if (document.visibilityState === 'visible') void loadBrokers();
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('online', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onResume);
    };
  }, [loadBrokers]);

  const updateForm = (id: 'groww' | 'angel_one', field: keyof BrokerFormState, value: string) => {
    setForms((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  };

  const handleSelectActive = async (brokerId: BrokerId, target: 'execution' | 'data') => {
    setMessage(null);
    setConnectingId(brokerId);
    try {
      const res = await fetch('/api/brokers/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId,
          setAsActiveExecution: target === 'execution',
          setAsActiveMarketData: target === 'data',
        }),
      });
      const d = await res.json();
      if (res.status === 401) {
        setAuthRequired(true);
      }
      if (!res.ok) {
        setMessage({ text: d.error ?? 'Failed to verify & switch broker.', tone: 'err' });
        return;
      }
      setMessage({
        text: `Active ${target === 'execution' ? 'execution broker' : 'market data provider'} set to ${brokerId}.`,
        tone: 'ok',
      });
      await loadBrokers();
    } finally {
      setConnectingId(null);
    }
  };

  const handleConnectSubmit = async (brokerId: 'groww' | 'angel_one', e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setConnectingId(brokerId);
    try {
      const f = forms[brokerId];
      const payload: Record<string, string> = {};
      if (f.apiKey.trim()) payload.apiKey = f.apiKey.trim();
      if (f.apiSecret.trim()) payload.apiSecret = f.apiSecret.trim();
      if (f.accessToken.trim()) payload.accessToken = f.accessToken.trim();
      if (f.clientCode.trim()) payload.clientCode = f.clientCode.trim();
      if (f.mpin.trim()) payload.mpin = f.mpin.trim();
      if (f.totp.trim()) payload.totp = f.totp.trim();
      if (f.totpSecret.trim()) payload.totpSecret = f.totpSecret.trim();
      if (f.staticIp.trim()) payload.staticIp = f.staticIp.trim();

      const res = await fetch('/api/brokers/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId,
          setAsActiveExecution: false,
          ...(Object.keys(payload).length > 0 ? { credentials: payload } : {}),
        }),
      });
      const d = await res.json();
      if (res.status === 401) {
        setAuthRequired(true);
      }
      if (!res.ok) {
        setMessage({
          text: d.error ?? `Failed to authenticate ${brokerId}.`,
          tone: 'err',
        });
        return;
      }
      // Clear transient secrets from browser React state immediately after submission
      setForms((prev) => ({ ...prev, [brokerId]: { ...EMPTY_FORM } }));
      setOpenSetupId(null);
      setMessage({
        text: `${brokerId} authenticated and verified (${d.broker?.status ?? 'CONNECTED'}).`,
        tone: 'ok',
      });
      await loadBrokers();
    } finally {
      setConnectingId(null);
    }
  };

  const handleTestConnection = async (brokerId: BrokerId) => {
    setMessage(null);
    setTestingId(brokerId);
    try {
      const res = await fetch('/api/brokers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brokerId }),
      });
      const d = await res.json();
      if (res.status === 401) {
        setAuthRequired(true);
      }
      if (!d.ok) {
        setMessage({
          text: `${brokerId} test (${d.status}): ${d.error ?? 'Connection check failed'}`,
          tone: 'err',
        });
      } else {
        setMessage({
          text: `${brokerId} verified (${d.status}) in ${d.latencyMs}ms · Funds: ₹${Number(d.availableFundsInr ?? 0).toLocaleString('en-IN')}`,
          tone: 'ok',
        });
      }
      await loadBrokers();
    } finally {
      setTestingId(null);
    }
  };

  const handleDisconnect = async (brokerId: BrokerId) => {
    setMessage(null);
    const res = await fetch('/api/brokers/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brokerId }),
    });
    const d = await res.json();
    if (res.status === 401) {
      setAuthRequired(true);
    }
    if (!res.ok) {
      setMessage({ text: d.error ?? 'Disconnect failed.', tone: 'err' });
      return;
    }
    setMessage({ text: `${brokerId} disconnected and encrypted session cleared.`, tone: 'ok' });
    await loadBrokers();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">My Brokers & Multi-Account Execution Gate</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Official Groww Trade API v1 &amp; Angel One SmartAPI integrations. Broker status never shows CONNECTED without a live verified API check, and credentials are encrypted server-side only.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadBrokers()}
          className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300"
        >
          Sync Broker Status
        </button>
      </div>

      {authRequired && (
        <SessionAuthBanner
          contextLabel="broker connections & execution controls"
          onAuthenticated={async () => {
            setMessage(null);
            await loadBrokers();
          }}
        />
      )}

      {message && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            message.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {brokers.map((b) => {
          const isReal = b.brokerId === 'groww' || b.brokerId === 'angel_one';
          const effectiveStatus: BrokerConnectionStatus =
            connectingId === b.brokerId ? 'CONNECTING' : b.status;
          const connected = isConnectedStatus(b.status);

          return (
            <Panel
              key={b.brokerId}
              title={b.displayName}
              subtitle={b.apiAccessStatus}
              right={
                <div className="flex items-center gap-2">
                  <BrokerLogo brokerId={b.brokerId} />
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                      effectiveStatus,
                    )}`}
                  >
                    {effectiveStatus}
                  </span>
                </div>
              }
            >
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg bg-[var(--bg-panel-elevated)] p-2.5">
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Account ID</span>
                    <span className="font-mono font-semibold">
                      {b.accountIdentifierMasked ?? 'Not Linked'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Available Funds</span>
                    <span className="font-mono font-semibold tabular-nums">
                      ₹{b.availableFundsInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Available Margin</span>
                    <span className="font-mono tabular-nums">
                      ₹{(b.availableMarginInr ?? b.availableFundsInr).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Used Margin</span>
                    <span className="font-mono tabular-nums">
                      ₹{b.marginUsedInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Market Data</span>
                    <span>{b.marketDataPermission ? 'Granted' : 'Unavailable'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Order Execution</span>
                    <span>{b.executionPermission ? 'Enabled' : 'Locked / Read-Only'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Static IP (SEBI)</span>
                    <span>
                      {b.staticIpRequired
                        ? b.staticIpConfigured
                          ? 'Configured'
                          : 'Missing (Orders Blocked)'
                        : 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">Session Expiry</span>
                    <span className="font-mono text-[10px]">
                      {b.sessionExpiryUtc ? b.sessionExpiryUtc.slice(0, 16).replace('T', ' ') + 'Z' : '—'}
                    </span>
                  </div>
                </div>

                {b.lastSyncUtc && (
                  <p className="text-[10px] text-[var(--text-secondary)]">
                    Last verified sync: <span className="font-mono">{b.lastSyncUtc}</span>
                  </p>
                )}

                <p className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-2 text-[11px] text-[var(--text-secondary)]">
                  {b.lastError ?? b.notes}
                </p>

                {capabilities?.[b.brokerId] && (
                  <div className="rounded border border-[var(--border-subtle)] p-2 text-[11px] space-y-1">
                    <div className="font-semibold text-[var(--text-secondary)]">API Capabilities</div>
                    <div className="grid grid-cols-2 gap-1 text-[10px] sm:grid-cols-3">
                      <span>Quotes: {capabilities[b.brokerId].supportsLiveQuotes ? 'YES' : 'NO'}</span>
                      <span>Candles: {capabilities[b.brokerId].supportsHistoricalCandles ? 'YES' : 'NO'}</span>
                      <span>Option Chain: {capabilities[b.brokerId].supportsOptionChain ? 'YES' : 'NO'}</span>
                      <span>Native SL: {capabilities[b.brokerId].supportsNativeStopLoss ? 'YES' : 'NO'}</span>
                      <span>Trailing SL: {capabilities[b.brokerId].supportsTrailingStop ? 'YES' : 'UNSUPPORTED'}</span>
                      <span>Modify/Partial: {capabilities[b.brokerId].supportsOrderModify ? 'YES' : 'NO'}</span>
                    </div>
                  </div>
                )}

                {isReal && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenSetupId((cur) => (cur === b.brokerId ? null : b.brokerId))
                      }
                      className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-300"
                    >
                      {connected ? 'Reconnect' : 'Connect Broker'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTestConnection(b.brokerId)}
                      disabled={testingId === b.brokerId}
                      className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 font-semibold hover:border-cyan-500/40"
                    >
                      {testingId === b.brokerId ? 'Testing…' : 'Test Connection'}
                    </button>
                    {connected && (
                      <button
                        type="button"
                        onClick={() => void handleDisconnect(b.brokerId)}
                        className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 font-semibold text-red-300"
                      >
                        Disconnect
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setOpenGuideId((cur) => (cur === b.brokerId ? null : b.brokerId))
                      }
                      className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Setup Guide
                    </button>
                  </div>
                )}

                {openSetupId === b.brokerId && (b.brokerId === 'groww' || b.brokerId === 'angel_one') && (
                  <form
                    onSubmit={(e) => void handleConnectSubmit(b.brokerId as 'groww' | 'angel_one', e)}
                    className="space-y-2 rounded-lg border border-cyan-500/30 bg-[var(--bg-panel-elevated)] p-3"
                  >
                    <p className="text-[11px] font-semibold text-cyan-300">
                      Official API Session Connect ({b.displayName})
                    </p>
                    <p className="text-[10px] text-[var(--text-secondary)]">
                      Sent directly over HTTPS to server-side official API adapters. Tokens are AES-256-GCM encrypted in the server vault; raw PINs are never saved to disk or localStorage.
                    </p>
                    {b.brokerId === 'groww' ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="password"
                          placeholder="Groww API Key (for Checksum/TOTP flow)"
                          value={forms.groww.apiKey}
                          onChange={(e) => updateForm('groww', 'apiKey', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          placeholder="Groww API Secret (SHA-256 Checksum)"
                          value={forms.groww.apiSecret}
                          onChange={(e) => updateForm('groww', 'apiSecret', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          placeholder="Or Direct Daily Access Token (expires 06:00 IST)"
                          value={forms.groww.accessToken}
                          onChange={(e) => updateForm('groww', 'accessToken', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs sm:col-span-2"
                        />
                        <input
                          type="text"
                          placeholder="Whitelisted Static IPv4 (optional)"
                          value={forms.groww.staticIp}
                          onChange={(e) => updateForm('groww', 'staticIp', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs sm:col-span-2"
                        />
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="password"
                          placeholder="SmartAPI Key"
                          value={forms.angel_one.apiKey}
                          onChange={(e) => updateForm('angel_one', 'apiKey', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Angel One Client Code"
                          value={forms.angel_one.clientCode}
                          onChange={(e) => updateForm('angel_one', 'clientCode', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          placeholder="Trading PIN (transient login only)"
                          value={forms.angel_one.mpin}
                          onChange={(e) => updateForm('angel_one', 'mpin', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="6-digit TOTP (or enter TOTP Secret)"
                          value={forms.angel_one.totp}
                          onChange={(e) => updateForm('angel_one', 'totp', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Registered Static IPv4"
                          value={forms.angel_one.staticIp}
                          onChange={(e) => updateForm('angel_one', 'staticIp', e.target.value)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs sm:col-span-2"
                        />
                      </div>
                    )}
                    <div className="flex gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={connectingId === b.brokerId}
                        className="rounded bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 font-semibold text-emerald-300"
                      >
                        {connectingId === b.brokerId ? 'Verifying…' : 'Verify & Save Session'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenSetupId(null)}
                        className="rounded border border-[var(--border-subtle)] px-3 py-1.5"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {openGuideId === b.brokerId && (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3 text-[11px] space-y-1.5">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {b.brokerId === 'groww'
                        ? 'Groww Trading API Official Setup Guide'
                        : 'Angel One SmartAPI Official Setup Guide'}
                    </div>
                    {b.brokerId === 'groww' ? (
                      <ol className="list-decimal pl-4 space-y-1 text-[var(--text-secondary)]">
                        <li>Log in to Groww Web &rarr; Profile &rarr; Settings &rarr; Trading APIs (API subscription required where applicable).</li>
                        <li>Generate an API Key + API Secret (or daily Access Token; resets daily at ~06:00 IST).</li>
                        <li>Whitelist your fixed execution gateway Static IPv4 in the Groww API portal (mandatory for SEBI API orders).</li>
                        <li>Set Vercel/Render server env vars (`GROWW_API_KEY`, `GROWW_API_SECRET`, `GROWW_ACCESS_TOKEN`, `GROWW_STATIC_IP`) or verify above.</li>
                      </ol>
                    ) : (
                      <ol className="list-decimal pl-4 space-y-1 text-[var(--text-secondary)]">
                        <li>Create a Trading API app on <span className="font-mono">smartapi.angelone.in</span> &amp; register your primary Static IPv4.</li>
                        <li>Enable TOTP 2FA on <span className="font-mono">smartapi.angelone.in/enable-totp</span>.</li>
                        <li>Authenticate via `loginByPassword` with Client Code, Trading PIN, and 6-digit TOTP above or via server env vars.</li>
                        <li>Keep `LIVE_TRADING_ENABLED=false` until read-only quotes, funds, and positions are confirmed live.</li>
                      </ol>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSelectActive(b.brokerId, 'execution')}
                    disabled={activeBroker === b.brokerId || !connected}
                    className={`flex-1 rounded-lg border py-2 font-semibold disabled:opacity-50 ${
                      activeBroker === b.brokerId
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                    }`}
                  >
                    {activeBroker === b.brokerId
                      ? 'Active Execution Broker'
                      : connected
                        ? 'Set Execution Broker'
                        : 'Verify Session to Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSelectActive(b.brokerId, 'data')}
                    disabled={activeDataProvider === b.brokerId || !connected}
                    className={`rounded-lg border px-3 py-2 font-semibold disabled:opacity-50 ${
                      activeDataProvider === b.brokerId
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {activeDataProvider === b.brokerId ? 'Active Data' : 'Use Data'}
                  </button>
                </div>
              </div>
            </Panel>
          );
        })}
      </div>

      {compliance && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(['groww', 'angel_one'] as const).map((id) => {
            const c = compliance[id];
            return (
              <Panel
                key={id}
                title={`${id === 'groww' ? 'Groww' : 'Angel One'} 10-Point Activation & Compliance Gate`}
                right={
                  <span
                    className={
                      c.allPassed ? 'text-emerald-400 text-xs font-bold' : 'text-amber-400 text-xs font-bold'
                    }
                  >
                    {c.allPassed ? 'LIVE EXECUTION READY' : 'LIVE LOCKED'}
                  </span>
                }
              >
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <div>Broker Auth: <strong>{c.brokerAuthorized ? 'YES' : 'NO'}</strong></div>
                  <div>Static IP: <strong>{c.staticIpSatisfied ? 'YES' : 'NO'}</strong></div>
                  <div>Market Session: <strong>{c.marketSessionValid ? 'OPEN' : 'CLOSED'}</strong></div>
                  <div>Funds Verified: <strong>{c.availableFundsVerified ? 'YES' : 'NO'}</strong></div>
                  <div>Kill Switch Unlocked: <strong>{c.liveKillSwitchUnlocked ? 'YES' : 'NO'}</strong></div>
                  <div>Risk &amp; Daily Loss: <strong>{c.riskLimitsPassed && c.dailyLossLimitOk ? 'OK' : 'BLOCKED'}</strong></div>
                </div>
                {c.blockers.length > 0 && (
                  <ul className="mt-2 list-disc pl-4 text-[11px] text-amber-300 space-y-0.5">
                    {c.blockers.map((blk, i) => (
                      <li key={i}>{blk}</li>
                    ))}
                  </ul>
                )}
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
