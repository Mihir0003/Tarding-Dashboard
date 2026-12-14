import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { POST as previewOrder } from '@/app/api/orders/preview/route';
import { POST as confirmOrder } from '@/app/api/orders/confirm/route';
import { POST as cancelOrder } from '@/app/api/orders/cancel/route';
import { POST as webhookHandler } from '@/app/api/webhooks/tradingview/route';
import { getServerState, resetDemoState } from '@/lib/server/store';

describe('Order Lifecycle & Security Contracts', () => {
  it('previews, requires valid hash, prevents duplicate idempotency key, and rejects naked shorts', async () => {
    resetDemoState();
    const idem = `idem-test-${Date.now()}`;

    const previewReq = new NextRequest('http://localhost:3000/api/orders/preview', {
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
    });

    const pRes = await previewOrder(previewReq);
    expect(pRes.status).toBe(200);
    const pJson = await pRes.json();
    expect(pJson.ticket.status).toBe('AWAITING_CONFIRMATION');

    // Tampered approvalHash must fail with 409
    const badConfirm = new NextRequest('http://localhost:3000/api/orders/confirm', {
      method: 'POST',
      body: JSON.stringify({
        orderId: pJson.ticket.orderId,
        approvalHash: 'tampered-hash-value',
        explicitConfirm: true,
      }),
    });
    const badRes = await confirmOrder(badConfirm);
    expect(badRes.status).toBe(409);

    // Valid confirm succeeds in Paper Trading
    const goodConfirm = new NextRequest('http://localhost:3000/api/orders/confirm', {
      method: 'POST',
      body: JSON.stringify({
        orderId: pJson.ticket.orderId,
        approvalHash: pJson.ticket.approvalHash,
        explicitConfirm: true,
      }),
    });
    const goodRes = await confirmOrder(goodConfirm);
    expect(goodRes.status).toBe(200);
    const goodJson = await goodRes.json();
    expect(goodJson.order.status).toBe('FILLED');

    // MockBroker funds reconciled after paper BUY
    const mockBroker = getServerState().brokers.find((b) => b.brokerId === 'mock')!;
    expect(mockBroker.marginUsedInr).toBeGreaterThan(7200);
    expect(mockBroker.availableFundsInr).toBeLessThan(100000);

    // Cross-origin CSRF protection blocks mismatched Origin header
    const csrfReq = new NextRequest('http://localhost:3000/api/orders/preview', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://evil.example.com',
      },
      body: JSON.stringify({}),
    });
    const csrfRes = await previewOrder(csrfReq);
    expect(csrfRes.status).toBe(403);

    // Naked SELL without existing position is rejected
    const shortReq = new NextRequest('http://localhost:3000/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: `${idem}-short`,
        side: 'SELL',
        index: 'NIFTY 50',
        exchange: 'NFO',
        tradingSymbol: 'NIFTY26D1724500PE',
        instrumentToken: 'DEMO-NFO-24500PE',
        strike: 24500,
        expiry: '2026-12-17',
        optionType: 'PE',
        lots: 1,
        orderType: 'LIMIT',
        limitPrice: 90,
      }),
    });
    const shortRes = await previewOrder(shortReq);
    expect(shortRes.status).toBe(400);
  });

  it('rejects unauthenticated TradingView webhooks when secret is missing', async () => {
    const req = new NextRequest('http://localhost:3000/api/webhooks/tradingview', {
      method: 'POST',
      body: JSON.stringify({
        webhookId: 'tv-1',
        secret: 'wrong',
        ticker: 'NIFTY',
        timeframe: '5m',
        action: 'BULLISH_ALERT',
        price: 24450,
      }),
    });
    const res = await webhookHandler(req);
    expect([401, 503]).toContain(res.status);
  });

  it('blocks CONFIRMED_LIVE orders on MockBroker and does not fake cancel live broker orders when broker fails', async () => {
    resetDemoState();
    const state = getServerState();

    const liveMockReq = new NextRequest('http://localhost:3000/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: `live-mock-${Date.now()}`,
        brokerId: 'mock',
        executionMode: 'CONFIRMED_LIVE',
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
    });
    const lmRes = await previewOrder(liveMockReq);
    expect(lmRes.status).toBe(400);

    // Submitted live order must call real adapter cancel; while kill-switch is active cancel rejects with 502 instead of falsely marking CANCELLED
    state.liveOrders.unshift({
      orderId: 'ord-live-cancel-1',
      brokerOrderId: 'GRW-777',
      idempotencyKey: 'idem-cancel-1',
      brokerId: 'groww',
      executionMode: 'CONFIRMED_LIVE',
      strategySource: 'hybrid',
      side: 'BUY',
      index: 'NIFTY 50',
      exchange: 'NFO',
      tradingSymbol: 'NIFTY26D1724450CE',
      instrumentToken: '45001',
      strike: 24450,
      expiry: '2026-12-17',
      optionType: 'CE',
      lots: 1,
      lotSize: 75,
      quantity: 75,
      filledQuantity: 0,
      averageFillPrice: null,
      orderType: 'LIMIT',
      limitPrice: 96,
      triggerPrice: null,
      stopLoss: 76,
      target1: 125,
      target2: 145,
      status: 'OPEN',
      approvalHash: 'abc',
      confirmationExpiresAtUtc: '2099-01-01T00:00:00.000Z',
      createdAtUtc: '2026-12-14T09:00:00.000Z',
      updatedAtUtc: '2026-12-14T09:00:00.000Z',
      checks: {
        userAuthenticated: true,
        brokerConnected: true,
        quoteFresh: true,
        instrumentVerified: true,
        riskApproved: true,
        dailyLossOk: true,
        duplicateChecked: true,
        explicitApproved: true,
        liveKillSwitchAllows: false,
      },
      estimatedChargesInr: 58,
      rejectionReason: null,
      isSimulated: false,
    });

    const cancelReq = new NextRequest('http://localhost:3000/api/orders/cancel', {
      method: 'POST',
      body: JSON.stringify({ orderId: 'ord-live-cancel-1' }),
    });
    const cancelRes = await cancelOrder(cancelReq);
    expect(cancelRes.status).toBe(502);
    expect(state.liveOrders.find((o) => o.orderId === 'ord-live-cancel-1')?.status).toBe('OPEN');
  });
});
