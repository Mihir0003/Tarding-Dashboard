import { describe, expect, it, vi } from 'vitest';
import { OrderTicket } from '@liquidity-intelligence/shared-types';
import { GrowwBrokerAdapter } from './groww';
import {
  AngelOneBrokerAdapter,
  generateTotpCode,
  parseAngelOneDerivativeMaster,
} from './angelOne';
import { evaluateLiveComplianceChecklist } from './registry';

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));

function makeDummyTicket(brokerId: 'groww' | 'angel_one'): OrderTicket {
  return {
    orderId: 'ord-live-1',
    brokerOrderId: 'BRK-9988',
    idempotencyKey: 'idem-live-1',
    brokerId,
    executionMode: 'CONFIRMED_LIVE',
    strategySource: 'hybrid',
    side: 'BUY',
    index: 'NIFTY 50',
    exchange: 'NFO',
    tradingSymbol: 'NIFTY17DEC24450CE',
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
    status: 'AWAITING_CONFIRMATION',
    approvalHash: 'abc12345',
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
  };
}

describe('Official Groww & Angel One Broker Contracts', () => {
  it('parses Angel One OpenAPIScripMaster for NIFTY 50 and SENSEX derivatives without hardcoded lot sizes', () => {
    const records = [
      {
        token: '51001',
        symbol: 'NIFTY17DEC2424450CE',
        name: 'NIFTY',
        expiry: '17DEC2026',
        strike: '2445000.000000',
        lotsize: '75',
        instrumenttype: 'OPTIDX',
        exch_seg: 'NFO',
        tick_size: '5.000000',
      },
      {
        token: '81002',
        symbol: 'SENSEX18DEC2480500PE',
        name: 'SENSEX',
        expiry: '18DEC2026',
        strike: '8050000.000000',
        lotsize: '20',
        instrumenttype: 'OPTIDX',
        exch_seg: 'BFO',
        tick_size: '5.000000',
      },
    ];

    const nifty = parseAngelOneDerivativeMaster(records, 'NIFTY 50');
    expect(nifty.length).toBe(1);
    expect(nifty[0].strike).toBe(24450);
    expect(nifty[0].lotSize).toBe(75);
    expect(nifty[0].optionType).toBe('CE');

    const sensex = parseAngelOneDerivativeMaster(records, 'SENSEX');
    expect(sensex.length).toBe(1);
    expect(sensex[0].strike).toBe(80500);
    expect(sensex[0].lotSize).toBe(20);
    expect(sensex[0].optionType).toBe('PE');
  });

  it('generates RFC 6238 TOTP and enforces static IP + kill-switch guards on Angel One', async () => {
    const totp = generateTotpCode('JBSWY3DPEHPK3PXP', 1700000000000);
    expect(totp).toMatch(/^\d{6}$/);

    const angelNoIp = new AngelOneBrokerAdapter({
      apiKey: 'test-key',
      clientCode: 'A1234',
      accessToken: 'jwt-tok',
      staticIp: '',
    });

    process.env.LIVE_TRADING_ENABLED = 'true';
    const resNoIp = await angelNoIp.placeOrder(makeDummyTicket('angel_one'));
    expect(resNoIp.success).toBe(false);
    expect(resNoIp.message).toContain('SEBI static IP');
    process.env.LIVE_TRADING_ENABLED = 'false';

    const compliance = await evaluateLiveComplianceChecklist({ brokerId: 'angel_one' });
    expect(compliance.allPassed).toBe(false);
    expect(compliance.blockers.length).toBeGreaterThan(0);
  });

  it('handles Groww uncertain timeout as UNKNOWN and reconciles order status safely', async () => {
    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('ETIMEDOUT'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          payload: {
            order_status: 'EXECUTED',
            filled_quantity: 75,
            average_fill_price: 96.4,
          },
        }),
      });

    const groww = new GrowwBrokerAdapter({
      accessToken: 'groww-tok',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    process.env.LIVE_TRADING_ENABLED = 'true';
    const timeoutRes = await groww.placeOrder(makeDummyTicket('groww'));
    expect(timeoutRes.success).toBe(false);
    expect(timeoutRes.status).toBe('UNKNOWN');
    expect(timeoutRes.uncertainTimeout).toBe(true);
    process.env.LIVE_TRADING_ENABLED = 'false';

    const rec = await groww.reconcileOrder(makeDummyTicket('groww'));
    expect(rec.success).toBe(true);
    expect(rec.status).toBe('FILLED');
    expect(rec.filledQuantity).toBe(75);
    expect(rec.averageFillPrice).toBe(96.4);
  });
});
