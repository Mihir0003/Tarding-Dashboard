'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Panel } from '@/components/StatusBadges';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('trader@liquidity-intelligence.local');
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) {
      const d = await res.json();
      setError(d.error ?? 'Authentication failed.');
      return;
    }
    router.push('/');
  };

  return (
    <div className="mx-auto max-w-md py-12">
      <Panel
        title="Single-User Terminal Sign In"
        subtitle="Creates an HttpOnly HMAC-signed session cookie"
      >
        <form onSubmit={handleLogin} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[var(--text-secondary)]">Authorized Trader Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-3 py-2"
            />
          </label>
          {error && <p className="text-red-400">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-lg bg-cyan-500/20 border border-cyan-500/40 py-2 font-semibold text-cyan-300"
          >
            Start Session
          </button>
        </form>
      </Panel>
    </div>
  );
}
