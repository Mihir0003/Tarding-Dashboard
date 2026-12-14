'use client';

import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const APP_VERSION = '4.3.0';

export function PwaControls() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const standaloneMatch =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(Boolean(standaloneMatch));

    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|Chrome/i.test(ua);
    setIsIosSafari(isIos && isSafari && !standaloneMatch);

    setIsOnline(window.navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    if ('serviceWorker' in window.navigator) {
      window.navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          if (reg.waiting) setWaitingWorker(reg.waiting);
          reg.addEventListener('updatefound', () => {
            const next = reg.installing;
            if (!next) return;
            next.addEventListener('statechange', () => {
              if (next.state === 'installed' && window.navigator.serviceWorker.controller) {
                setWaitingWorker(next);
              }
            });
          });
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const triggerInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const res = await deferredPrompt.userChoice;
      if (res.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    if (isIosSafari) {
      setShowIosGuide(true);
    }
  };

  const applyUpdate = () => {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    setWaitingWorker(null);
    window.location.reload();
  };

  return (
    <>
      {!isOnline && (
        <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2 py-1 text-[11px] font-bold text-red-400">
          <WifiOff className="h-3.5 w-3.5" />
          OFFLINE
        </span>
      )}

      {waitingWorker && (
        <button
          type="button"
          onClick={applyUpdate}
          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
          title="Apply new Liquidity Intelligence deployment"
        >
          <RefreshCw className="h-3 w-3" />
          Update App
        </button>
      )}

      {!isStandalone && (deferredPrompt || isIosSafari) && (
        <button
          type="button"
          onClick={triggerInstall}
          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/25"
        >
          {isIosSafari ? <Share className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
          Install App
        </button>
      )}

      {showIosGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl border border-cyan-500/30 bg-[var(--bg-panel)] p-4 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <strong className="text-sm text-cyan-300">Install on iPhone / iPad (Safari)</strong>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowIosGuide(false)}
                className="rounded p-1 text-[var(--text-secondary)] hover:bg-slate-500/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[var(--text-secondary)]">
              iOS Safari installs web apps via the browser Share menu (no automatic native prompt):
            </p>
            <ol className="list-decimal pl-4 space-y-1.5 text-[var(--text-primary)]">
              <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
              <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> to launch Liquidity Intelligence in standalone mode.</li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
