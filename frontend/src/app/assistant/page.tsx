'use client';

import React, { useState } from 'react';
import { Panel } from '@/components/StatusBadges';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tools?: string[];
}

const QUICK_COMMANDS = [
  'Analyse NIFTY 50 now',
  'Analyse SENSEX now',
  'Scan both indices',
  'Explain the latest YouTube trading instruction',
  'Show open positions',
  'Show today\'s trading performance',
];

export default function AssistantPage() {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Liquidity Intelligence Assistant ready. All replies are grounded in deterministic backend tools. Ask to analyse NIFTY 50, SENSEX, open positions, stream instructions, or daily reports.',
    },
  ]);

  const sendMessage = async (prompt: string) => {
    if (!prompt.trim() || loading) return;
    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: prompt }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply ?? data.error ?? 'No response.',
          tools: data.toolCallsUsed ?? [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">AI Trading Assistant</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Tool-grounded market assistant. Never fabricates prices/probabilities or independently authorizes real-money orders.
        </p>
      </div>

      <Panel title="Quick Commands">
        <div className="flex flex-wrap gap-2">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => sendMessage(cmd)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-3 py-1.5 text-xs hover:border-cyan-500/40 hover:text-cyan-300"
            >
              {cmd}
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="Conversation">
        <div className="space-y-3 max-h-[55dvh] overflow-y-auto overscroll-contain pr-1">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl p-3 text-xs whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'ml-auto max-w-2xl bg-cyan-500/15 border border-cyan-500/30'
                  : 'mr-auto max-w-3xl terminal-panel-elevated'
              }`}
            >
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {m.role === 'user' ? 'Trader' : 'Deterministic AI Assistant'}
              </p>
              <p>{m.text}</p>
              {m.tools && m.tools.length > 0 && (
                <p className="mt-2 font-mono text-[10px] text-cyan-400">
                  Tools: {m.tools.join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="mt-4 flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about NIFTY 50, SENSEX, option setups, YouTube instructions, or positions..."
            className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-4 py-2 text-xs font-semibold text-cyan-300 disabled:opacity-50"
          >
            {loading ? 'Analysing...' : 'Send'}
          </button>
        </form>
      </Panel>
    </div>
  );
}
