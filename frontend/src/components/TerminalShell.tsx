'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Briefcase,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FlaskConical,
  Globe,
  Layers,
  LayoutDashboard,
  ListOrdered,
  Menu,
  Moon,
  Radio,
  Settings,
  ShieldAlert,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { PwaControls } from '@/components/PwaManager';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/terminal', label: 'Trading Terminal', icon: CandlestickChart },
  { href: '/live-stream', label: 'Live Stream Trading', icon: Radio },
  { href: '/assistant', label: 'AI Trading Assistant', icon: Bot },
  { href: '/option-chain', label: 'Option Chain', icon: Layers },
  { href: '/market-intelligence', label: 'Market Intelligence', icon: Globe },
  { href: '/brokers', label: 'My Brokers', icon: Cpu },
  { href: '/capital', label: 'Capital Management', icon: Wallet },
  { href: '/positions', label: 'My Positions', icon: Briefcase },
  { href: '/orders', label: 'Order Book', icon: ListOrdered },
  { href: '/paper-trading', label: 'Paper Trading', icon: FlaskConical },
  { href: '/backtesting', label: 'Backtesting', icon: BarChart3 },
  { href: '/journal', label: 'Trade Journal', icon: BookOpen },
  { href: '/analytics', label: 'Performance Analytics', icon: Activity },
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/system-health', label: 'System Health', icon: ShieldAlert },
] as const;

interface HealthSummary {
  demoMode: boolean;
  liveTradingEnabled: boolean;
  emergencyKillSwitch: boolean;
  activeExecutionBroker: string;
  executionMode: string;
  marketSession?: {
    phase: string;
    note: string;
  };
  globalAutoSelection?: {
    selectedRegion: string;
  };
  marketDataProviders?: Array<{
    status: string;
  }>;
}

export function TerminalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [istClock, setIstClock] = useState<string>('--:--:-- IST');
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const ist = new Date(now.getTime() + 19800 * 1000);
      setIstClock(`${ist.toISOString().slice(11, 19)} IST`);
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setHealth(d);
      })
      .catch(() => {});
    fetch('/api/auth/session')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setAuthenticated(Boolean(d.authenticated));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('light', next === 'light');
  };

  return (
    <div className="flex min-h-[100dvh] w-full bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Primary Navigation"
        className={`hidden md:flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-60'
        } shrink-0`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-3">
          {!collapsed && (
            <Link href="/" className="flex items-center gap-2 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 font-bold text-xs">
                LI
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold tracking-wider uppercase text-cyan-400">
                  Liquidity
                </p>
                <p className="truncate text-[10px] text-[var(--text-secondary)]">
                  Intelligence V4
                </p>
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-slate-500/10 hover:text-[var(--text-primary)]"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30'
                    : 'text-[var(--text-secondary)] hover:bg-slate-500/10 hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="border-t border-[var(--border-subtle)] p-3 text-[11px] text-[var(--text-secondary)] space-y-1">
            <div className="flex items-center justify-between">
              <span>Live Execution</span>
              <span className="font-semibold text-amber-400">
                {health?.liveTradingEnabled ? 'UNLOCKED' : 'LOCKED'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Broker</span>
              <span className="font-mono uppercase text-[var(--text-primary)]">
                {health?.activeExecutionBroker ?? 'mock'}
              </span>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <aside
            className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-[var(--bg-panel)] border-r border-[var(--border-subtle)] h-full"
          >
            <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
              <span className="text-sm font-bold text-cyan-400">Liquidity Intelligence V4</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-slate-500/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav aria-label="Mobile Navigation" className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30'
                        : 'text-[var(--text-secondary)] hover:bg-slate-500/10'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 px-3 py-2 backdrop-blur-md sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-2 text-[var(--text-secondary)] hover:bg-slate-500/10 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                health?.marketDataProviders?.some((p) => p.status === 'CONNECTED')
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {health?.demoMode
                ? 'TEST FIXTURE MODE'
                : health?.marketDataProviders?.some((p) => p.status === 'CONNECTED')
                  ? 'LIVE MARKET DATA'
                  : 'DATA UNAVAILABLE'}
            </span>

            <span className="hidden sm:inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
              Auto Region: <strong className="ml-1 text-[var(--text-primary)]">{health?.globalAutoSelection?.selectedRegion ?? 'CHECK'}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] px-2.5 py-1 font-mono text-xs tabular-nums text-[var(--text-primary)]">
              {istClock}
            </span>

            <span className="hidden lg:inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-400">
              {health?.liveTradingEnabled
                ? `${health.executionMode} · ${health.activeExecutionBroker.toUpperCase()}`
                : 'ANALYSIS ONLY · BROKER NOT CONNECTED'}
            </span>

            {health?.emergencyKillSwitch && (
              <span className="rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-[11px] font-bold text-red-400">
                KILL SWITCH ACTIVE
              </span>
            )}

            <PwaControls />

            {authenticated === false && (
              <Link
                href="/login"
                className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/25"
              >
                Sign In
              </Link>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle dark or light theme"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel-elevated)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 space-y-5 safe-pb-nav md:pb-5">{children}</main>

        {/* Compact Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile Quick Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 flex md:hidden items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 backdrop-blur-md px-1 py-1.5"
          style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
        >
          {[
            { href: '/', label: 'Market', icon: LayoutDashboard },
            { href: '/terminal', label: 'Terminal', icon: CandlestickChart },
            { href: '/market-intelligence', label: 'Global', icon: Globe },
            { href: '/positions', label: 'Positions', icon: Briefcase },
            { href: '/settings', label: 'Settings', icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-w-[56px] flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
                  active ? 'text-cyan-400' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
