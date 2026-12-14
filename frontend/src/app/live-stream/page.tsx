'use client';

import React, { useEffect, useState } from 'react';
import {
  ExtractedInstruction,
  StreamInputProviderType,
  StreamSessionState,
  TranscriptEvent,
} from '@liquidity-intelligence/shared-types';
import { Panel } from '@/components/StatusBadges';

export default function LiveStreamTradingPage() {
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [providerType, setProviderType] = useState<StreamInputProviderType>('SIMULATED_STREAM_EVENTS');
  const [streamState, setStreamState] = useState<StreamSessionState>('IDLE');
  const [limitationNotice, setLimitationNotice] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptEvent[]>([]);
  const [instructions, setInstructions] = useState<ExtractedInstruction[]>([]);
  const [manualText, setManualText] = useState('Nifty 24450 CE ko 96 ke upar buy karna SL 76 target 125');
  const [selectedIndex, setSelectedIndex] = useState<'NIFTY 50' | 'SENSEX'>('NIFTY 50');

  const refreshEvents = async () => {
    const [sRes, eRes] = await Promise.all([
      fetch('/api/stream/status'),
      fetch('/api/stream/events'),
    ]);
    if (sRes.ok) {
      const sData = await sRes.json();
      setStreamState(sData.streamState);
      setVideoId(sData.youtubeVideoId ?? null);
    }
    if (eRes.ok) {
      const eData = await eRes.json();
      setTranscripts(eData.transcriptEvents ?? []);
      setInstructions(eData.extractedInstructions ?? []);
    }
  };

  useEffect(() => {
    refreshEvents();
  }, []);

  const handleStart = async () => {
    const res = await fetch('/api/stream/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        youtubeUrl,
        providerType,
        indices: [selectedIndex],
        brokerId: 'mock',
        allocatedCapitalInr: 100000,
        strategyMode: 'hybrid',
        executionMode: 'PAPER_TRADING',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setStreamState(data.streamState);
      setVideoId(data.youtubeVideoId ?? null);
      setLimitationNotice(data.limitationNotice ?? null);
    }
  };

  const handleStateAction = async (action: 'pause' | 'resume' | 'stop') => {
    const res = await fetch(`/api/stream/${action}`, { method: 'POST' });
    if (res.ok) {
      const d = await res.json();
      setStreamState(d.streamState);
    }
  };

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    await fetch('/api/stream/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: manualText,
        language: 'hinglish',
        defaultIndex: selectedIndex,
        isSimulated: providerType === 'SIMULATED_STREAM_EVENTS',
      }),
    });
    await refreshEvents();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Live Stream Trading</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Authorized Hindi, English, and Hinglish stream instruction monitoring with deterministic risk & contract validation.
        </p>
      </div>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
        <strong>YouTube API Compliance Notice:</strong> Embedding a public YouTube stream only displays the official player; it does not grant raw audio or caption extraction. Use an authorized creator/transcription feed, manual transcript input, or simulated stream events. Unattended real-money execution from streams is disabled.
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="Stream Configuration & Controls" right={<span className="rounded bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-300">{streamState}</span>}>
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">YouTube Live URL</span>
              <input
                type="url"
                placeholder="https://www.youtube.com/watch?v=..."
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
              />
            </label>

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

            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">Target Index</span>
              <select
                value={selectedIndex}
                onChange={(e) => setSelectedIndex(e.target.value as 'NIFTY 50' | 'SENSEX')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-2"
              >
                <option value="NIFTY 50">NIFTY 50</option>
                <option value="SENSEX">SENSEX</option>
              </select>
            </label>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleStart} className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 font-semibold text-emerald-300">
                Start
              </button>
              <button type="button" onClick={() => handleStateAction('pause')} className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-amber-300">
                Pause
              </button>
              <button type="button" onClick={() => handleStateAction('resume')} className="rounded-lg border border-cyan-500/40 px-3 py-1.5 text-cyan-300">
                Resume
              </button>
              <button type="button" onClick={() => handleStateAction('stop')} className="rounded-lg border border-red-500/40 px-3 py-1.5 text-red-300">
                Stop
              </button>
            </div>

            {limitationNotice && (
              <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                {limitationNotice}
              </p>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-2" title="Official YouTube Player & Manual/Simulated Transcript Input">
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

            <form onSubmit={handleSubmitManual} className="flex flex-wrap gap-2">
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
                Extract & Validate
              </button>
            </form>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Live Transcript Feed" subtitle="Timestamped source excerpts">
          <div className="space-y-2 max-h-80 overflow-y-auto overscroll-contain text-xs">
            {transcripts.map((t) => (
              <div key={t.eventId} className="terminal-panel-elevated rounded-lg p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>{t.timestampIst}</span>
                  <span>{t.language.toUpperCase()} • {t.isSimulated ? 'SIMULATED' : 'INPUT'}</span>
                </div>
                <p className="mt-1 text-[var(--text-primary)]">{t.text}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Extracted Structured Instructions" subtitle="Untrusted text validation pipeline">
          <div className="space-y-2 max-h-80 overflow-y-auto overscroll-contain text-xs">
            {instructions.map((inst) => (
              <div key={inst.instructionId} className="terminal-panel-elevated rounded-lg p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {inst.action} {inst.index ?? ''} {inst.strike ?? ''} {inst.optionType ?? ''}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                      inst.validationStatus === 'VALID'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : inst.validationStatus === 'REJECTED_NEGATION' || inst.validationStatus === 'STALE'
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
      </div>
    </div>
  );
}
