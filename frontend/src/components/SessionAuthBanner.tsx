'use client';

import React, { useState } from 'react';
import { Panel } from '@/components/StatusBadges';

interface SessionAuthBannerProps {
  onAuthenticated: () => void | Promise<void>;
  contextLabel?: string;
}

/**
 * Inline single-user terminal sign-in banner shown when an API returns 401.
 * Creates the HttpOnly HMAC-signed session cookie via POST /api/auth/session
 * and immediately re-runs the caller's data loader.
 */
export function SessionAuthBanner({
  onAuthenticated,
  contextLabel = 'this screen',
}: SessionAuthBannerProps) {
  const [email, setEmail] = useState('trader@liquidity-intelligence.local');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? 'Authentication failed.');
        return;
      }
      await onAuthenticated();
    } catch {
      setError('Network error while starting terminal session.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel
      title="Authentication Required"
      subtitle={`Start a single-user terminal session to unlock ${contextLabel}.`}
    >
      <form
        onSubmit={handleSignIn}
        className="flex flex-col gap-2.5 sm:flex-row sm:items-end text-xs"
      >
        <label className="flex-1 space-y-1">
          <span className="text-[var(--text-secondary)]">Authorized Trader Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="trader@liquidity-intelligence.local"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg border border-cyan-500/40 bg-cyan-500/20 px-4 py-2 font-semibold text-cyan-300 disabled:opacity-50"
        >
          {submitting ? 'Starting Session...' : 'Start Session'}
        </button>
      </form>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </Panel>
  );
}
