import { describe, expect, it } from 'vitest';
import { calculatePositionSizing } from './riskEngine.js';
import { DEFAULT_RISK_SETTINGS } from './demoData.js';

describe('Capital & Risk Engine', () => {
  it('calculates affordable and risk-adjusted lots accurately', () => {
    const res = calculatePositionSizing({
      index: 'NIFTY 50',
      optionPremiumInr: 100,
      stopLossPremiumInr: 80,
      targetPremiumInr: 140,
      lotSize: 75,
      currentDailyLossInr: 0,
      openPositionsCount: 0,
      tradesTodayCount: 0,
      currentIndexExposureInr: 0,
      slippagePct: 0.3,
      settings: DEFAULT_RISK_SETTINGS,
    });

    expect(res.decision).toBe('ALLOW_TRADE');
    expect(res.permissibleLots).toBeGreaterThanOrEqual(1);
    expect(res.quantity).toBe(res.permissibleLots * 75);
    expect(res.potentialLossAtStopInr).toBeGreaterThan(0);
    expect(res.stopLossDisclosure).toContain('not guaranteed');
  });

  it('returns zero permissible lots and NO_TRADE when 1 lot exceeds risk budget', () => {
    const res = calculatePositionSizing({
      index: 'NIFTY 50',
      optionPremiumInr: 200,
      stopLossPremiumInr: 100, // 100 * 75 = ₹7,500 risk > ₹3,000 maxRiskPerTradeInr
      targetPremiumInr: 320,
      lotSize: 75,
      currentDailyLossInr: 0,
      openPositionsCount: 0,
      tradesTodayCount: 0,
      currentIndexExposureInr: 0,
      slippagePct: 0.35,
      settings: DEFAULT_RISK_SETTINGS,
    });

    expect(res.permissibleLots).toBe(0);
    expect(res.quantity).toBe(0);
    expect(res.decision).toBe('NO_TRADE');
    expect(res.blockedReason).toContain('exceeds allowed risk budget');
  });

  it('blocks trading when daily loss limit is reached', () => {
    const res = calculatePositionSizing({
      index: 'NIFTY 50',
      optionPremiumInr: 80,
      stopLossPremiumInr: 65,
      targetPremiumInr: 110,
      lotSize: 75,
      currentDailyLossInr: 6000,
      openPositionsCount: 0,
      tradesTodayCount: 1,
      currentIndexExposureInr: 0,
      slippagePct: 0.35,
      settings: DEFAULT_RISK_SETTINGS,
    });

    expect(res.decision).toBe('NO_TRADE');
    expect(res.permissibleLots).toBe(0);
    expect(res.blockedReason).toContain('Daily loss limit reached');
  });

  it('rejects invalid stop loss >= entry premium for option buying', () => {
    const res = calculatePositionSizing({
      index: 'NIFTY 50',
      optionPremiumInr: 100,
      stopLossPremiumInr: 105,
      targetPremiumInr: 140,
      lotSize: 75,
      currentDailyLossInr: 0,
      openPositionsCount: 0,
      tradesTodayCount: 0,
      currentIndexExposureInr: 0,
      slippagePct: 0.35,
      settings: DEFAULT_RISK_SETTINGS,
    });

    expect(res.decision).toBe('NO_TRADE');
    expect(res.blockedReason).toContain('Invalid stop loss');
  });

  it('steps down permissibleLots when estimated brokerage & charges push stop loss over risk cap', () => {
    // raw+slippage = 2932.5 <= 2960, plus ~₹57 charges = ~2989.5 > 2960 -> steps down to 0
    const boundaryOneLot = calculatePositionSizing({
      index: 'NIFTY 50',
      optionPremiumInr: 100,
      stopLossPremiumInr: 61,
      targetPremiumInr: 150,
      lotSize: 75,
      slippagePct: 0.05,
      settings: {
        ...DEFAULT_RISK_SETTINGS,
        maxRiskPerTradeInr: 2960,
      },
    });
    expect(boundaryOneLot.permissibleLots).toBe(0);
    expect(boundaryOneLot.decision).toBe('NO_TRADE');

    // raw+slippage for 2 lots = 5865 <= 5900, charges push 2 lots > 5900 -> steps down to 1 lot!
    const stepDownToOne = calculatePositionSizing({
      index: 'NIFTY 50',
      optionPremiumInr: 100,
      stopLossPremiumInr: 61,
      targetPremiumInr: 150,
      lotSize: 75,
      slippagePct: 0.05,
      settings: {
        ...DEFAULT_RISK_SETTINGS,
        maxRiskPerTradeInr: 5900,
      },
    });
    expect(stepDownToOne.decision).toBe('ALLOW_TRADE');
    expect(stepDownToOne.permissibleLots).toBe(1);
    expect(stepDownToOne.potentialLossAtStopInr).toBeLessThanOrEqual(5900);
  });
});
