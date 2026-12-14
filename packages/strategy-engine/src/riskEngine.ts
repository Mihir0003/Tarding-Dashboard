import {
  PositionSizingInput,
  PositionSizingInputSchema,
  PositionSizingResult,
} from '@liquidity-intelligence/shared-types';

const STOP_LOSS_DISCLOSURE =
  'Stop-loss execution is not guaranteed during market gaps, rapid volatility spikes, illiquid option spreads, or broker/exchange outages. Option buying carries full premium loss risk.';

/**
 * Computes conservative Indian F&O option-buying charges (flat discount broker + statutory fees).
 * Used strictly as an estimate for pre-trade planning and paper trading.
 */
export function estimateOptionTradeCharges(
  buyTurnoverInr: number,
  sellTurnoverInr: number,
  brokeragePerOrderInr = 20,
): { brokerageInr: number; taxesAndChargesInr: number } {
  const brokerageInr = Number((brokeragePerOrderInr * 2).toFixed(2));
  const totalTurnover = buyTurnoverInr + sellTurnoverInr;
  // Approximate NSE/BSE F&O option statutory charges:
  // Exchange txn ~0.03503%, SEBI 0.0001%, Stamp duty 0.003% (buy), STT 0.1% (sell premium), GST 18% on (brokerage + txn)
  const exchangeTxn = totalTurnover * 0.0003503;
  const sebi = totalTurnover * 0.000001;
  const stampDuty = buyTurnoverInr * 0.00003;
  const stt = sellTurnoverInr * 0.001;
  const gst = (brokerageInr + exchangeTxn + sebi) * 0.18;
  const taxesAndChargesInr = Number((exchangeTxn + sebi + stampDuty + stt + gst).toFixed(2));
  return { brokerageInr, taxesAndChargesInr };
}

function buildBlockedResult(
  remainingAvailableCapitalInr: number,
  blockedReason: string,
): PositionSizingResult {
  return {
    affordableLots: 0,
    riskAdjustedLots: 0,
    permissibleLots: 0,
    quantity: 0,
    requiredPremiumInr: 0,
    estimatedBrokerageInr: 0,
    estimatedTaxesAndChargesInr: 0,
    estimatedSlippageInr: 0,
    potentialLossAtStopInr: 0,
    conditionalTargetProfitInr: 0,
    riskRewardRatio: 0,
    maxExposureInr: 0,
    remainingAvailableCapitalInr: Number(Math.max(0, remainingAvailableCapitalInr).toFixed(2)),
    decision: 'NO_TRADE',
    blockedReason,
    stopLossDisclosure: STOP_LOSS_DISCLOSURE,
  };
}

/**
 * Deterministic position sizing for Indian Index Options (BUY CE / BUY PE only).
 * Enforces both affordability and strict risk/exposure/daily-loss ceilings.
 */
export function calculatePositionSizing(rawInput: PositionSizingInput): PositionSizingResult {
  const input = PositionSizingInputSchema.parse(rawInput);
  const {
    optionPremiumInr,
    stopLossPremiumInr,
    targetPremiumInr,
    lotSize,
    brokerFundsInr,
    currentDailyLossInr,
    openPositionsCount,
    tradesTodayCount,
    currentIndexExposureInr,
    slippagePct,
    settings,
  } = input;

  const effectiveCapitalPool = Math.min(
    settings.allocatedTradingCapitalInr,
    settings.totalAvailableCapitalInr,
    brokerFundsInr ?? settings.allocatedTradingCapitalInr,
  );

  if (currentDailyLossInr >= settings.maxDailyLossInr) {
    return buildBlockedResult(
      effectiveCapitalPool,
      `Daily loss limit reached (₹${currentDailyLossInr.toFixed(0)} / ₹${settings.maxDailyLossInr.toFixed(0)}).`,
    );
  }

  if (tradesTodayCount >= settings.maxTradesPerDay) {
    return buildBlockedResult(
      effectiveCapitalPool,
      `Maximum daily trade count reached (${tradesTodayCount}/${settings.maxTradesPerDay}).`,
    );
  }

  if (openPositionsCount >= settings.maxOpenPositions) {
    return buildBlockedResult(
      effectiveCapitalPool,
      `Maximum open positions reached (${openPositionsCount}/${settings.maxOpenPositions}).`,
    );
  }

  const remainingRiskBudgetToday = Math.max(0, settings.maxDailyLossInr - currentDailyLossInr);
  const perTradeRiskCap = Math.min(settings.maxRiskPerTradeInr, remainingRiskBudgetToday);

  if (stopLossPremiumInr >= optionPremiumInr) {
    return buildBlockedResult(
      effectiveCapitalPool,
      'Invalid stop loss: stop-loss premium must be strictly below entry premium for option buying.',
    );
  }

  const perLotCapital = optionPremiumInr * lotSize;
  const riskPerUnit = optionPremiumInr - stopLossPremiumInr;
  const estimatedSlippagePerUnit = (optionPremiumInr * slippagePct) / 100;
  const perLotRiskWithSlippage = (riskPerUnit + estimatedSlippagePerUnit * 2) * lotSize;

  const remainingIndexExposure = Math.max(
    0,
    settings.maxExposurePerIndexInr - currentIndexExposureInr,
  );

  const affordableLots = Math.floor(
    Math.min(effectiveCapitalPool, remainingIndexExposure) / perLotCapital,
  );
  const riskAdjustedLots = Math.floor(perTradeRiskCap / perLotRiskWithSlippage);
  let permissibleLots = Math.max(0, Math.min(affordableLots, riskAdjustedLots));

  let quantity = 0;
  let requiredPremiumInr = 0;
  let estimatedSlippageInr = 0;
  let stopCharges = { brokerageInr: 0, taxesAndChargesInr: 0 };
  let targetCharges = { brokerageInr: 0, taxesAndChargesInr: 0 };
  let potentialLossAtStopInr = 0;

  // Step down permissibleLots if statutory charges + slippage push total stop loss above perTradeRiskCap
  while (permissibleLots >= 1) {
    quantity = permissibleLots * lotSize;
    requiredPremiumInr = Number((quantity * optionPremiumInr).toFixed(2));
    const stopExitTurnover = quantity * stopLossPremiumInr;
    const targetExitTurnover = quantity * targetPremiumInr;
    estimatedSlippageInr = Number((quantity * estimatedSlippagePerUnit * 2).toFixed(2));
    stopCharges = estimateOptionTradeCharges(requiredPremiumInr, stopExitTurnover);
    targetCharges = estimateOptionTradeCharges(requiredPremiumInr, targetExitTurnover);
    potentialLossAtStopInr = Number(
      (
        quantity * riskPerUnit +
        stopCharges.brokerageInr +
        stopCharges.taxesAndChargesInr +
        estimatedSlippageInr
      ).toFixed(2),
    );
    if (potentialLossAtStopInr <= perTradeRiskCap) {
      break;
    }
    permissibleLots -= 1;
  }

  if (permissibleLots < 1) {
    const reason =
      affordableLots < 1
        ? `Insufficient capital or index exposure for 1 lot (requires ₹${perLotCapital.toFixed(2)}, available pool ₹${Math.min(effectiveCapitalPool, remainingIndexExposure).toFixed(2)}).`
        : `1 lot risk at stop including estimated charges (₹${(potentialLossAtStopInr || perLotRiskWithSlippage).toFixed(2)}) exceeds allowed risk budget (₹${perTradeRiskCap.toFixed(2)}).`;
    return buildBlockedResult(effectiveCapitalPool, reason);
  }

  const rewardPerUnit = Math.max(0, targetPremiumInr - optionPremiumInr);
  const conditionalTargetProfitInr = Number(
    Math.max(
      0,
      quantity * rewardPerUnit -
        targetCharges.brokerageInr -
        targetCharges.taxesAndChargesInr -
        estimatedSlippageInr,
    ).toFixed(2),
  );

  const riskRewardRatio =
    potentialLossAtStopInr > 0
      ? Number((conditionalTargetProfitInr / potentialLossAtStopInr).toFixed(2))
      : 0;

  return {
    affordableLots,
    riskAdjustedLots,
    permissibleLots,
    quantity,
    requiredPremiumInr,
    estimatedBrokerageInr: targetCharges.brokerageInr,
    estimatedTaxesAndChargesInr: targetCharges.taxesAndChargesInr,
    estimatedSlippageInr,
    potentialLossAtStopInr,
    conditionalTargetProfitInr,
    riskRewardRatio,
    maxExposureInr: requiredPremiumInr,
    remainingAvailableCapitalInr: Number(
      Math.max(0, effectiveCapitalPool - requiredPremiumInr).toFixed(2),
    ),
    decision: 'ALLOW_TRADE',
    blockedReason: null,
    stopLossDisclosure: STOP_LOSS_DISCLOSURE,
  };
}
