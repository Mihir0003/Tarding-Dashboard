'use client';

import React, { useEffect, useState } from 'react';
import { GlobalMarketItem } from '@liquidity-intelligence/shared-types';
import { FreshnessBadge, Panel } from '@/components/StatusBadges';

export default function MarketIntelligencePage() {
  const [items, setItems] = useState<GlobalMarketItem[]>([]);

  useEffect(() => {
    fetch('/api/market/quote?index=BOTH&global=true')
      .then((r) => r.json())
      .then((d) => setItems(d.globalIntelligence ?? []));
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Global Market Intelligence</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Macro, institutional flow, and global benchmark context. Informational only — never an automatic trading trigger.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => (
          <Panel
            key={item.id}
            title={item.name}
            subtitle={item.sourceLabel}
            right={<FreshnessBadge freshness={item.freshness} isSimulated={item.isSimulated} />}
          >
            <div className="space-y-2 text-xs">
              <div className="flex items-baseline justify-between">
                <span className="text-base font-bold tabular-nums">{item.value}</span>
                {item.change && (
                  <span
                    className={`font-semibold ${
                      item.sentiment === 'BULLISH'
                        ? 'text-emerald-400'
                        : item.sentiment === 'BEARISH'
                          ? 'text-red-400'
                          : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.change}
                  </span>
                )}
              </div>
              <p className="text-[var(--text-secondary)]">{item.contextNote}</p>
              <p className="text-[10px] text-[var(--text-muted)]">
                Timestamp: {item.timestampUtc}
              </p>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
