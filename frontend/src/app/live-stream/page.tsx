'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BrokerId,
  ExecutionMode,
  ExtractedInstruction,
  OrderTicket,
  PositionRecord,
  StrategyMode,
  StreamInputProviderType,
  StreamSessionState,
  TranscriptEvent,
  TranscriptLanguage,
} from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';
import { SessionAuthBanner } from '@/components/SessionAuthBanner';

interface StreamExecutionLog {
  id: string;
  timestampUtc: string;
  instructionId: string;
  outcome: string;
  executed: boolean;
  reason: string;
  crossCheckSummary?: string;
}

const STREAM_PRESETS: Array<{ label: string; lang: TranscriptLanguage; text: string }> = [
  {
    label: 'Hinglish Buy CE',
    lang: 'hinglish',
    text: 'Nifty 24450 CE ko 96 ke upar buy karna SL 76 target 125',
  },
  {
    label: 'Hindi Devanagari',
    lang: 'hi',
    text: 'निफ्टी 24450 कॉल 96 के ऊपर खरीदना एसएल 76 टारगेट 125',
  },
  {
    label: 'Negation (Block)',
    lang: 'hinglish',
    text: 'Abhi entry mat lena, market volatile hai',
  },
  {
    label: 'Correction',
    lang: 'hinglish',
    text: 'Sorry 24450 CE nahi, Nifty 24500 CE ko 78 ke upar buy karna SL 60 target 105',
  },
  {
    label: 'Partial Exit + BE',
    lang: 'hinglish',
    text: 'Half quantity book karo aur SL cost to cost karo',
  },
];

export default function LiveStreamTradingPage() {
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [providerType, setProviderType] = useState<StreamInputProviderType>('SIMULATED_STREAM_EVENTS');
  const [strategyMode, setStrategyMode] = useState<StrategyMode>('hybrid');
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('PAPER_TRADING');
  const [brokerId, setBrokerId] = useState<BrokerId>('mock');
  const [allocatedCapitalInr, setAllocatedCapitalInr] = useState(100000);
  const [monitoringStartIst, setMonitoringStartIst] = useState('09:15');
  const [monitoringEndIst, setMonitoringEndIst] = useState('15:30');
  const [selectedIndex, setSelectedIndex] = useState<'NIFTY 50' | 'SENSEX' | 'BOTH'>('NIFTY 50');

  const [streamState, setStreamState] = useState<StreamSessionState>('IDLE');
  const [authRequired, setAuthRequired] = useState(false);
  const [limitationNotice, setLimitationNotice] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptEvent[]>([]);
  const [instructions, setInstructions] = useState<ExtractedInstruction[]>([]);
  const [executions, setExecutions] = useState<StreamExecutionLog[]>([]);
  const [paperPositions, setPaperPositions] = useState<PositionRecord[]>([]);
  const [paperOrders, setPaperOrders] = useState<OrderTicket[]>([]);

  const [manualText, setManualText] = useState(STREAM_PRESETS[0].text);
  const [manualLang, setManualLang] = useState<TranscriptLanguage>('hinglish');
  const [inspectResult, setInspectResult] = useState<{
    videoId: string;
    title: string | null;
    channelName: string | null;
    broadcastStatus: string;
    processingDelayMs: number;
    limitation: string;
  } | null>(null);
  const [visualStrike, setVisualStrike] = useState('24500');
  const [visualEntry, setVisualEntry] = useState('24520');
  const [visualLabel, setVisualLabel] = useState<'BUY' | 'SELL' | 'NEUTRAL'>('BUY');
  const [visualResult, setVisualResult] = useState<{
    marketSpotReference: number;
    spotDivergencePct: number | null;
    crossCheckPassed: boolean;
    disclosure: string;
  } | null>(null);

  const inspectStreamUrl = async (urlToInspect?: string) => {
    const targetUrl = (urlToInspect ?? youtubeUrl).trim();
    if (!targetUrl) return;
    const res = await fetch('/api/stream/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ youtubeUrl: targetUrl }),
    });
    const d = await res.json();
    if (res.status === 401) {
      setAuthRequired(true);
    }
    if (res.ok) {
      setInspectResult({
        videoId: d.videoId,
        title: d.title,
        channelName: d.channelName,
        broadcastStatus: d.broadcastStatus,
        processingDelayMs: d.processingDelayMs,
        limitation: d.limitation,
      });
      setVideoId(d.videoId);
    } else {
      setActionFeedback(d.error ?? 'Invalid YouTube URL.');
    }
  };

  const handleVisualCrossCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/stream/visual-frame', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        index: selectedIndex === 'BOTH' ? 'NIFTY 50' : selectedIndex,
        strike: Number(visualStrike) || null,
        optionType: visualLabel === 'SELL' ? 'PE' : 'CE',
        timeframe: '5m',
        onScreenLabel: visualLabel,
        entryLevel: Number(visualEntry) || null,
        authorizedSourceLabel: 'Authorized Visual Chart Frame',
      }),
    });
    const d = await res.json();
    if (res.status === 401) {
      setAuthRequired(true);
    }
    if (!res.ok) {
      setActionFeedback(d.error ?? 'Visual frame cross-check failed.');
      return;
    }
    setVisualResult(d);
  };

  const refreshEvents = useCallback(async () => {
    const [sRes, eRes] = await Promise.all([
      fetch('/api/stream/status'),
      fetch('/api/stream/events'),
    ]);
    if (sRes.status === 401 || eRes.status === 401) {
      setAuthRequired(true);
      return;
    }
    if (sRes.ok && eRes.ok) {
      setAuthRequired(false);
    }
    if (sRes.ok) {
      const sData = await sRes.json();
      setStreamState(sData.streamState);
      setVideoId(sData.youtubeVideoId ?? null);
    }
    if (eRes.ok) {
      const eData = await eRes.json();
      setTranscripts(eData.transcriptEvents ?? []);
      setInstructions(eData.extractedInstructions ?? []);
      setExecutions(eData.streamExecutions ?? []);
      setPaperPositions(eData.paperPositions ?? []);
      setPaperOrders(eData.paperOrders ?? []);
    }
  }, []);

  useEffect(() => {
    refreshEvents();
  }, [refreshEvents]);

  // Real-time polling while monitoring is active
  useEffect(() => {
    if (streamState !== 'MONITORING') return;
    const id = setInterval(() => {
      refreshEvents();
    }, 2500);
    return () => clearInterval(id);
  }, [streamState, refreshEvents]);

  const handleStart = async () => {
    setActionFeedback(null);
    if (youtubeUrl.trim()) {
      await inspectStreamUrl(youtubeUrl);
    }
    const indices = selectedIndex === 'BOTH' ? ['NIFTY 50', 'SENSEX'] : [selectedIndex];
    const res = await fetch('/api/stream/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        youtubeUrl,
        providerType,
        indices,
        brokerId,
        allocatedCapitalInr,
        strategyMode,
        executionMode,
        monitoringStartIst,
        monitoringEndIst,
      }),
    });
    const data = await res.json();
    if (res.status === 401) {
      setAuthRequired(true);
    }
    if (!res.ok) {
      setActionFeedback(data.error ?? 'Failed to start monitoring.');
      return;
    }
    setStreamState(data.streamState);
    setVideoId(data.youtubeVideoId ?? null);
    setLimitationNotice(data.limitationNotice ?? null);
    setActionFeedback(`Monitoring started (${strategyMode} / ${executionMode}).`);
  };

  const handleStateAction = async (action: 'pause' | 'resume' | 'stop' | 'end') => {
    setActionFeedback(null);
    const res = await fetch(`/api/stream/${action}`, { method: 'POST' });
    const d = await res.json();
    if (res.status === 401) {
      setAuthRequired(true);
      setActionFeedback(d.error ?? 'Authentication required.');
      return;
    }
    if (res.ok) {
      setStreamState(d.streamState);
      if (action === 'end') {
        setActionFeedback(
          `Stream ended: new stream entries blocked while ${d.openPositionsMonitoredIndependently ?? 0} open position(s) remain independently monitored.`,
        );
      }
    }
  };

  const handleEmergencyStop = async () => {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emergencyKillSwitch: true }),
    });
    await handleStateAction('stop');
    setActionFeedback('Emergency trading kill switch activated and stream monitoring stopped.');
  };

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    setActionFeedback(null);
    const res = await fetch('/api/stream/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: manualText,
        language: manualLang,
        defaultIndex: selectedIndex === 'BOTH' ? 'NIFTY 50' : selectedIndex,
        isSimulated: providerType === 'SIMULATED_STREAM_EVENTS',
        autoPaperExecute: true,
      }),
    });
    const d = await res.json();
    if (res.status === 401) {
      setAuthRequired(true);
    }
    if (!res.ok) {
      setActionFeedback(d.error ?? 'Failed to process transcript.');
    } else if (d.paperExecution) {
      setActionFeedback(`${d.paperExecution.outcome}: ${d.paperExecution.reason}`);
    }
    await refreshEvents();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Live Stream Trading</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Authorized Hindi, English & Hinglish stream monitoring with Hybrid cross-check, deduplication, and automated Paper Trading.
          </p>
        </div>
        <button
          type="button"
          onClick={handleEmergencyStop}
          className="rounded-lg border border-red-500/50 bg-red-500/15 px-3 py-1.5 text-xs font-bold text-red-300"
        >
          Emergency Stop
        </button>
      </div>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
        <strong>YouTube Permitted Access Notice:</strong> Official YouTube embeds (`youtube-nocookie.com`) render video only and do not expose raw audio or live caption tracks. Unauthorized audio scraping is disabled; use an authorized transcription/creator feed, manual input, or simulated stream events. Unattended real-money trading from streams is locked.
      </div>

      {authRequired && (
        <SessionAuthBanner
          contextLabel="live stream monitoring & transcript controls"
          onAuthenticated={async () => {
            setActionFeedback(null);
            await refreshEvents();
          }}
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel
          title="Session Configuration & Controls"
          right={
            <span
              className={`rounded px-2 py-0.5 text-xs font-semibold ${
                streamState === 'MONITORING'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : streamState === 'STREAM_ENDED'
                    ? 'bg-red-500/15 text-red-300'
                    : 'bg-cyan-500/15 text-cyan-300'
              }`}
            >
              {streamState}
            </span>
          }
        >
          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">YouTube Live URL</span>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
                />
                <button
                  type="button"
                  onClick={() => inspectStreamUrl()}
                  className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-2 font-semibold text-cyan-300"
                >
                  Inspect
                </button>
              </div>
            </label>

            {inspectResult && (
              <div className="rounded-lg border border-cyan-500/30 bg-[var(--bg-panel-elevated)] p-2 text-[11px] space-y-0.5">
                <div className="flex justify-between font-semibold">
                  <span className="truncate">{inspectResult.title ?? inspectResult.videoId}</span>
                  <span className="text-cyan-300">{inspectResult.broadcastStatus}</span>
                </div>
                <div className="text-[var(--text-secondary)]">
                  Channel: {inspectResult.channelName ?? 'Unavailable'} • Check Latency: {inspectResult.processingDelayMs}ms
                </div>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Authorized Input Provider</span>
              <select
                value={providerType}
                onChange={(e) => setProviderType(e.target.value as StreamInputProviderType)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
              >
                <option value="SIMULATED_STREAM_EVENTS">Simulated Stream Events</option>
                <option value="MANUAL_TRANSCRIPT">Manual Transcript Input</option>
                <option value="CREATOR_STRUCTURED_SIGNALS">Creator Structured Signals</option>
                <option value="AUTHORIZED_TRANSCRIPTION_FEED">Authorized Transcription Feed</option>
                <option value="AUTHORIZED_LIVE_CAPTIONS">Authorized Live Captions</option>
                <option value="CREATOR_AUDIO_FEED">Creator Audio Feed</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Index Scope</span>
                <select
                  value={selectedIndex}
                  onChange={(e) => setSelectedIndex(e.target.value as 'NIFTY 50' | 'SENSEX' | 'BOTH')}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2"
                >
                  <option value="NIFTY 50">NIFTY 50</option>
                  <option value="SENSEX">SENSEX</option>
                  <option value="BOTH">NIFTY + SENSEX</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Broker</span>
                <select
                  value={brokerId}
                  onChange={(e) => setBrokerId(e.target.value as BrokerId)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2"
                >
                  <option value="mock">MockBroker (Paper)</option>
                  <option value="groww">Groww (Locked)</option>
                  <option value="angel_one">Angel One (Locked)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Strategy Mode</span>
                <select
                  value={strategyMode}
                  onChange={(e) => setStrategyMode(e.target.value as StrategyMode)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2"
                >
                  <option value="hybrid">Hybrid (Tech + Stream)</option>
                  <option value="youtube_stream">YouTube Stream Only</option>
                  <option value="technical_combined">Technical Only</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Execution Mode</span>
                <select
                  value={executionMode}
                  onChange={(e) => setExecutionMode(e.target.value as ExecutionMode)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-2"
                >
                  <option value="PAPER_TRADING">Paper Trading (Auto)</option>
                  <option value="MONITOR_ONLY">Monitor Only</option>
                  <option value="CONFIRMED_LIVE" disabled>Live (Disabled)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Capital (₹)</span>
                <input
                  type="number"
                  value={allocatedCapitalInr}
                  onChange={(e) => setAllocatedCapitalInr(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1.5 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Start IST</span>
                <input
                  type="text"
                  value={monitoringStartIst}
                  onChange={(e) => setMonitoringStartIst(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1.5 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">End IST</span>
                <input
                  type="text"
                  value={monitoringEndIst}
                  onChange={(e) => setMonitoringEndIst(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1.5 font-mono"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              <button type="button" onClick={handleStart} className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 font-semibold text-emerald-300">
                Start
              </button>
              <button type="button" onClick={() => handleStateAction('pause')} className="rounded-lg border border-amber-500/40 px-2.5 py-1.5 text-amber-300">
                Pause
              </button>
              <button type="button" onClick={() => handleStateAction('resume')} className="rounded-lg border border-cyan-500/40 px-2.5 py-1.5 text-cyan-300">
                Resume
              </button>
              <button type="button" onClick={() => handleStateAction('stop')} className="rounded-lg border border-red-500/40 px-2.5 py-1.5 text-red-300">
                Stop
              </button>
              <button type="button" onClick={() => handleStateAction('end')} className="rounded-lg border border-slate-500/40 px-2.5 py-1.5 text-slate-300">
                Stream Ended
              </button>
            </div>

            {limitationNotice && (
              <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                {limitationNotice}
              </p>
            )}
            {actionFeedback && (
              <p className="rounded border border-cyan-500/30 bg-cyan-500/10 p-2 text-[11px] text-cyan-200">
                {actionFeedback}
              </p>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-2" title="Official YouTube Player & Live Transcript Ingestion">
          <div className="space-y-3">
            {videoId ? (
              <div className="aspect-video w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-black">
                <iframe
                  title="Official YouTube Live Stream"
                  src={`https://www.youtube-nocookie.com/embed/${videoId}`}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                Paste a YouTube Live URL and click Start to load the official embedded player.
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {STREAM_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setManualText(p.text);
                    setManualLang(p.lang);
                  }}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2 py-1 text-[11px] hover:border-cyan-500/40"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmitManual} className="flex flex-wrap gap-2">
              <select
                aria-label="Transcript language"
                value={manualLang}
                onChange={(e) => setManualLang(e.target.value as TranscriptLanguage)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2 text-xs"
              >
                <option value="hinglish">Hinglish</option>
                <option value="hi">Hindi (Devanagari)</option>
                <option value="en">English</option>
              </select>
              <input
                type="text"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="Enter Hindi / English / Hinglish instruction..."
                className="flex-1 min-w-[220px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-4 py-2 text-xs font-semibold text-cyan-300"
              >
                Extract & Process
              </button>
            </form>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="Live Transcript Feed" subtitle="Timestamped source excerpts">
          <div className="space-y-2 max-h-80 overflow-y-auto overscroll-contain text-xs">
            {transcripts.map((t) => (
              <div key={t.eventId} className="terminal-panel-elevated rounded-lg p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>{t.timestampIst}</span>
                  <span>{t.language.toUpperCase()} • {t.isSimulated ? 'SIM' : 'FEED'}</span>
                </div>
                <p className="mt-1 text-[var(--text-primary)]">{t.text}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Extracted & Validated Instructions" subtitle="Context, corrections & rejections">
          <div className="space-y-2 max-h-80 overflow-y-auto overscroll-contain text-xs">
            {instructions.map((inst) => (
              <div key={inst.instructionId} className="terminal-panel-elevated rounded-lg p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {inst.action} {inst.index ?? ''} {inst.strike ?? ''} {inst.optionType ?? ''}
                    {inst.isCorrection ? ' (CORRECTION)' : ''}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                      inst.validationStatus === 'VALID'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : inst.validationStatus === 'REJECTED_NEGATION' ||
                            inst.validationStatus === 'STALE' ||
                            inst.validationStatus === 'CONTRADICTORY'
                          ? 'bg-red-500/15 text-red-400'
                          : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {inst.validationStatus}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">“{inst.evidenceExcerpt}”</p>
                {inst.rejectionReasons.length > 0 && (
                  <p className="text-[11px] text-amber-300">{inst.rejectionReasons.join(' ')}</p>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Cross-Check & Paper Execution" subtitle={`${paperPositions.length} open pos • ${paperOrders.length} orders`}>
          <div className="space-y-2 max-h-80 overflow-y-auto overscroll-contain text-xs">
            {executions.length === 0 ? (
              <p className="text-[var(--text-secondary)]">
                Start monitoring and submit a valid Hindi/Hinglish instruction to view automated cross-check & simulated paper fills.
              </p>
            ) : (
              executions.map((ex) => (
                <div key={ex.id} className="terminal-panel-elevated rounded-lg p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className={ex.executed ? 'font-bold text-emerald-400' : 'font-bold text-amber-400'}>
                      {ex.outcome}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {ex.timestampUtc.slice(11, 19)} UTC
                    </span>
                  </div>
                  <p className="text-[11px]">{ex.reason}</p>
                  {ex.crossCheckSummary && (
                    <p className="text-[10px] text-cyan-300">{ex.crossCheckSummary}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>

      <Panel
        title="Authorized Visual Chart-Frame Cross-Check (Context Only)"
        subtitle="Audio/transcript separated from optional visual detections — never sole authorization for real-money orders"
      >
        <form onSubmit={handleVisualCrossCheck} className="flex flex-wrap items-end gap-2 text-xs">
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">On-Screen Label</span>
            <select
              value={visualLabel}
              onChange={(e) => setVisualLabel(e.target.value as 'BUY' | 'SELL' | 'NEUTRAL')}
              className="block rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5"
            >
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="NEUTRAL">NEUTRAL</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">Visible Strike</span>
            <input
              type="number"
              value={visualStrike}
              onChange={(e) => setVisualStrike(e.target.value)}
              className="block w-28 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)]">Visible Index Spot</span>
            <input
              type="number"
              value={visualEntry}
              onChange={(e) => setVisualEntry(e.target.value)}
              className="block w-32 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1.5 font-mono"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-300"
          >
            Cross-Check Against Market
          </button>
        </form>
        {visualResult && (
          <div className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] p-2.5 text-xs">
            <div className="flex flex-wrap gap-3">
              <span>Spot Ref: <strong className="font-mono">{visualResult.marketSpotReference}</strong></span>
              <span>Divergence: <strong className="font-mono">{visualResult.spotDivergencePct ?? 0}%</strong></span>
              <span className={visualResult.crossCheckPassed ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                {visualResult.crossCheckPassed ? 'SPOT ALIGNED' : 'SPOT DIVERGENT'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{visualResult.disclosure}</p>
          </div>
        )}
      </Panel>
    </div>
  );
}
