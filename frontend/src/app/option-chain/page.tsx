'use client';

import React, { useEffect, useState } from 'react';
import { IndexSymbol, OptionChainSnapshot } from '@liquidity-intelligence/shared-types';
import { FreshnessBadge, LoadingSkeleton, Panel } from '@/components/StatusBadges';

export default function OptionChainPage() {
  const [index, setIndex] = useState<IndexSymbol>('NIFTY 50');
  const [snapshot, setSnapshot] = useState<OptionChainSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const fetchChain = (initial: boolean) => {
      if (initial) {
        setSnapshot(null);
        setErrorMsg(null);
        setLoading(true);
      }
      fetch(`/api/market/option-chain?index=${encodeURIComponent(index)}`, { cache: 'no-store' })
        .then(async (r) => {
          if (!active) return;
          const d = await r.json().catch(() => null);
          if (r.ok && d && Array.isArray(d.rows)) {
            setSnapshot(d);
            setErrorMsg(null);
          } else if (initial) {
            setErrorMsg(
              d?.error ??
                'Live option chain DATA_UNAVAILABLE. Configure Groww or Angel One credentials.',
            );
          }
        })
        .finally(() => {
          if (active && initial) setLoading(false);
        });
    };

    fetchChain(true);
    const id = setInterval(() => fetchChain(false), 5000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [index]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Option Chain & Contract Analytics</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Greeks, open interest, bid-ask spread, liquidity score, and lot metadata.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['NIFTY 50', 'SENSEX'] as IndexSymbol[]).map((idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setIndex(idx)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                index === idx
                  ? 'border-cyan-500/40 bg-cyan-500/20 text-cyan-300'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {idx}
            </button>
          ))}
        </div>
      </div>

      {snapshot ? (
        <Panel
          title={`${snapshot.index} • Expiry ${snapshot.expiry}`}
          subtitle={`Spot ${snapshot.spotPrice} • ATM ${snapshot.atmStrike} • PCR (OI) ${snapshot.pcrOi ?? '—'} • Max Pain ${snapshot.maxPainStrike ?? '—'}`}
          right={<FreshnessBadge freshness={snapshot.freshness} isSimulated={snapshot.isSimulated} />}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th scope="col" className="py-2 px-2">CE OI</th>
                  <th scope="col" className="py-2 px-2">CE IV</th>
                  <th scope="col" className="py-2 px-2">CE Delta</th>
                  <th scope="col" className="py-2 px-2">CE LTP</th>
                  <th scope="col" className="py-2 px-2 text-center">STRIKE</th>
                  <th scope="col" className="py-2 px-2">PE LTP</th>
                  <th scope="col" className="py-2 px-2">PE Delta</th>
                  <th scope="col" className="py-2 px-2">PE IV</th>
                  <th scope="col" className="py-2 px-2">PE OI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {snapshot.rows.map((row) => {
                  const isAtm = row.strike === snapshot.atmStrike;
                  return (
                    <tr
                      key={row.strike}
                      className={isAtm ? 'bg-cyan-500/10 font-semibold' : undefined}
                    >
                      <td className="py-2 px-2">{row.ce ? (row.ce.oi / 100000).toFixed(1) + 'L' : '—'}</td>
                      <td className="py-2 px-2">{row.ce ? `${row.ce.iv}%` : '—'}</td>
                      <td className="py-2 px-2">{row.ce ? row.ce.greeks.delta : '—'}</td>
                      <td className="py-2 px-2 text-emerald-400">
                        {row.ce ? `₹${row.ce.ltp}` : '—'}
                      </td>
                      <td className="py-2 px-2 text-center font-mono">
                        {row.strike} {isAtm ? '(ATM)' : ''}
                      </td>
                      <td className="py-2 px-2 text-red-400">
                        {row.pe ? `₹${row.pe.ltp}` : '—'}
                      </td>
                      <td className="py-2 px-2">{row.pe ? row.pe.greeks.delta : '—'}</td>
                      <td className="py-2 px-2">{row.pe ? `${row.pe.iv}%` : '—'}</td>
                      <td className="py-2 px-2">{row.pe ? (row.pe.oi / 100000).toFixed(1) + 'L' : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : loading ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <Panel title="Option Chain DATA_UNAVAILABLE">
          <p className="text-xs text-amber-400 font-semibold">DATA_UNAVAILABLE / AUTHENTICATION_REQUIRED</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {errorMsg ?? 'Authorized Angel One / Groww credentials required for live NIFTY & SENSEX option chains. Synthetic option chains are disabled in production.'}
          </p>
        </Panel>
      )}
    </div>
  );
}
