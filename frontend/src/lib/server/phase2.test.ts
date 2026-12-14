import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { POST as assistantChat } from '@/app/api/assistant/chat/route';
import { POST as connectBroker } from '@/app/api/brokers/connect/route';
import { GET as getLivePositions } from '@/app/api/brokers/positions/route';
import { GET as getBrokerStatus } from '@/app/api/brokers/status/route';
import { GET as getCandles } from '@/app/api/market/candles/route';
import { GET as getOptionChain } from '@/app/api/market/option-chain/route';
import { GET as getQuote } from '@/app/api/market/quote/route';
import { POST as confirmOrder } from '@/app/api/orders/confirm/route';
import { POST as previewOrder } from '@/app/api/orders/preview/route';
import { POST as analyseStrategy } from '@/app/api/strategy/analyse/route';
import { POST as inspectStream } from '@/app/api/stream/inspect/route';
import { POST as crossCheckVisualFrame } from '@/app/api/stream/visual-frame/route';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { readDurableSnapshot, writeDurableSnapshot } from '@/lib/server/persistence';
import { getServerState, resetDemoState } from '@/lib/server/store';

afterEach(() => {
  resetDemoState();
});

describe('Phase 2 Production Safety & Integration Contracts', () => {
  it('prevents silent demo fallback in live provider mode (returns 503 DATA_UNAVAILABLE / NO_TRADE)', async () => {
    const state = getServerState();
    state.activeMarketDataProvider = 'angel_one';
    state.activeExecutionBroker = 'angel_one';

    const quoteRes = await getQuote(
      new NextRequest('http://localhost:3000/api/market/quote?index=NIFTY%2050'),
    );
    expect(quoteRes.status).toBe(503);
    const quoteJson = await quoteRes.json();
    expect(quoteJson.status).toBe('DATA_UNAVAILABLE');

    const candleRes = await getCandles(
      new NextRequest('http://localhost:3000/api/market/candles?index=NIFTY%2050&timeframe=5m'),
    );
    expect(candleRes.status).toBe(503);

    const chainRes = await getOptionChain(
      new NextRequest('http://localhost:3000/api/market/option-chain?index=NIFTY%2050'),
    );
    expect(chainRes.status).toBe(503);

    const livePosRes = await getLivePositions(
      new NextRequest('http://localhost:3000/api/brokers/positions?mode=CONFIRMED_LIVE'),
    );
    expect(livePosRes.status).toBe(503);

    const stratRes = await analyseStrategy(
      new NextRequest('http://localhost:3000/api/strategy/analyse', {
        method: 'POST',
        body: JSON.stringify({ index: 'NIFTY 50', timeframe: '5m' }),
      }),
    );
    expect(stratRes.status).toBe(200);
    const stratJson = await stratRes.json();
    expect(stratJson.signal.state).toBe('NO_TRADE');
    expect(stratJson.signal.dataFreshness).toBe('STALE');

    const previewRes = await previewOrder(
      new NextRequest('http://localhost:3000/api/orders/preview', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: `live-fail-${Date.now()}`,
          side: 'BUY',
          index: 'NIFTY 50',
          exchange: 'NFO',
          tradingSymbol: 'NIFTY26D1724450CE',
          instrumentToken: 'DEMO-NFO-24450CE',
          strike: 24450,
          expiry: '2026-12-17',
          optionType: 'CE',
          lots: 1,
          orderType: 'LIMIT',
          limitPrice: 96,
        }),
      }),
    );
    expect(previewRes.status).toBe(503);
  });

  it('serializes concurrent confirmOrder calls and persists state to durable snapshot', async () => {
    resetDemoState();
    const idem = `idem-race-${Date.now()}`;
    const pRes = await previewOrder(
      new NextRequest('http://localhost:3000/api/orders/preview', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: idem,
          side: 'BUY',
          index: 'NIFTY 50',
          exchange: 'NFO',
          tradingSymbol: 'NIFTY26D1724450CE',
          instrumentToken: 'DEMO-NFO-24450CE',
          strike: 24450,
          expiry: '2026-12-17',
          optionType: 'CE',
          lots: 1,
          orderType: 'LIMIT',
          limitPrice: 96,
        }),
      }),
    );
    const pJson = await pRes.json();

    const makeConfirmReq = () =>
      new NextRequest('http://localhost:3000/api/orders/confirm', {
        method: 'POST',
        body: JSON.stringify({
          orderId: pJson.ticket.orderId,
          approvalHash: pJson.ticket.approvalHash,
          explicitConfirm: true,
        }),
      });

    const [r1, r2] = await Promise.all([
      confirmOrder(makeConfirmReq()),
      confirmOrder(makeConfirmReq()),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const prevStateFile = process.env.LI_LOCAL_STATE_FILE;
    const tempSnapshotPath = `/tmp/li-snapshot-test-${Date.now()}.json`;
    process.env.LI_LOCAL_STATE_FILE = tempSnapshotPath;
    try {
      writeDurableSnapshot({ saved: 'ok', count: 1 });
      const restored = readDurableSnapshot();
      expect(restored).toEqual({ saved: 'ok', count: 1 });
    } finally {
      if (prevStateFile === undefined) delete process.env.LI_LOCAL_STATE_FILE;
      else process.env.LI_LOCAL_STATE_FILE = prevStateFile;
      fs.rmSync(tempSnapshotPath, { force: true });
    }
  });

  it('exposes accurate broker capabilities and rejects unconfigured Groww activation cleanly', async () => {
    expect(getBrokerAdapter('mock').getCapabilities().supportsTrailingStop).toBe(true);
    expect(getBrokerAdapter('groww').getCapabilities().supportsTrailingStop).toBe(false);
    expect(getBrokerAdapter('angel_one').getCapabilities().supportsTrailingStop).toBe(false);
    expect(getBrokerAdapter('angel_one').getCapabilities().supportsOptionChain).toBe(true);

    const statusRes = await getBrokerStatus(
      new NextRequest('http://localhost:3000/api/brokers/status'),
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.capabilities.groww.supportsTrailingStop).toBe(false);

    const connectRes = await connectBroker(
      new NextRequest('http://localhost:3000/api/brokers/connect', {
        method: 'POST',
        body: JSON.stringify({ brokerId: 'groww', setAsActiveExecution: true }),
      }),
    );
    expect(connectRes.status).toBe(412);
    const connectJson = await connectRes.json();
    expect(connectJson.requiresCredentials).toBe(true);
  });

  it('validates YouTube stream URLs and keeps visual chart frames non-authorizing', async () => {
    const badHost = await inspectStream(
      new NextRequest('http://localhost:3000/api/stream/inspect', {
        method: 'POST',
        body: JSON.stringify({ youtubeUrl: 'https://evil.example.com/watch?v=12345' }),
      }),
    );
    expect(badHost.status).toBe(400);

    const goodVisual = await crossCheckVisualFrame(
      new NextRequest('http://localhost:3000/api/stream/visual-frame', {
        method: 'POST',
        body: JSON.stringify({
          index: 'NIFTY 50',
          strike: 24500,
          optionType: 'CE',
          timeframe: '5m',
          onScreenLabel: 'BUY',
          entryLevel: 24510,
          authorizedSourceLabel: 'Authorized Chart Frame',
        }),
      }),
    );
    expect(goodVisual.status).toBe(200);
    const visualJson = await goodVisual.json();
    expect(visualJson.canAuthorizeRealMoneyOrder).toBe(false);
    expect(visualJson.sourceType).toBe('VISUAL');
  });

  it('answers English and Hinglish AI assistant queries using deterministic backend tools', async () => {
    const enRes = await assistantChat(
      new NextRequest('http://localhost:3000/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ message: 'Analyse NIFTY 50 and SENSEX setups now' }),
      }),
    );
    expect(enRes.status).toBe(200);
    const enJson = await enRes.json();
    expect(enJson.toolCallsUsed.length).toBeGreaterThan(0);
    expect(enJson.reply).toContain('NIFTY 50');

    const hiRes = await assistantChat(
      new NextRequest('http://localhost:3000/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Kya Nifty mein trade setup aur capital sizing ready hai?',
          language: 'hinglish',
        }),
      }),
    );
    expect(hiRes.status).toBe(200);
    const hiJson = await hiRes.json();
    expect(hiJson.toolCallsUsed).toContain('strategy.analyse(NIFTY 50)');
  });
});
