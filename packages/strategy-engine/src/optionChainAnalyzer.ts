import {
  CapitalRiskSettings,
  MarketDirection,
  OptionChainSnapshot,
  OptionContractQuote,
  OptionType,
  PositionSizingResult,
} from '@liquidity-intelligence/shared-types';
import { calculatePositionSizing } from './riskEngine.js';

export interface OptionContractSelection {
  selected: OptionContractQuote | null;
  sizing: PositionSizingResult | null;
  optionStopLoss: number | null;
  optionTarget1: number | null;
  optionTarget2: number | null;
  status: 'SELECTED' | 'NO_TRADE';
  reasons: string[];
}

/**
 * Evaluates verified option contracts from an OptionChainSnapshot.
 * Never hardcodes lot sizes or strike intervals and never fabricates unverified symbols.
 */
export function selectBestOptionContract(params: {
  snapshot: OptionChainSnapshot | null;
  direction: MarketDirection;
  riskSettings: CapitalRiskSettings;
  brokerFundsInr?: number;
  maxSpreadPct?: number;
  minLiquidityScore?: number;
}): OptionContractSelection {
  const {
    snapshot,
    direction,
    riskSettings,
    brokerFundsInr,
    maxSpreadPct = 3.0,
    minLiquidityScore = 50,
  } = params;

  if (!snapshot || snapshot.rows.length === 0) {
    return {
      selected: null,
      sizing: null,
      optionStopLoss: null,
      optionTarget1: null,
      optionTarget2: null,
      status: 'NO_TRADE',
      reasons: ['No option chain snapshot available.'],
    };
  }

  if (snapshot.freshness === 'STALE') {
    return {
      selected: null,
      sizing: null,
      optionStopLoss: null,
      optionTarget1: null,
      optionTarget2: null,
      status: 'NO_TRADE',
      reasons: ['Option chain data is STALE; trading blocked until fresh quotes arrive.'],
    };
  }

  if (direction === 'UNCERTAIN') {
    return {
      selected: null,
      sizing: null,
      optionStopLoss: null,
      optionTarget1: null,
      optionTarget2: null,
      status: 'NO_TRADE',
      reasons: ['Market direction is UNCERTAIN; no directional CE/PE contract selected.'],
    };
  }

  const desiredSide: OptionType = direction === 'UP' ? 'CE' : 'PE';
  const candidates: OptionContractQuote[] = [];

  for (const row of snapshot.rows) {
    const contract = desiredSide === 'CE' ? row.ce : row.pe;
    if (!contract) continue;
    if (!contract.verified) continue;
    if (contract.ltp <= 5) continue;
    const spreadPct = contract.ltp > 0 ? (contract.spread / contract.ltp) * 100 : 100;
    if (spreadPct > maxSpreadPct) continue;
    if (contract.liquidityScore < minLiquidityScore) continue;
    candidates.push(contract);
  }

  if (candidates.length === 0) {
    return {
      selected: null,
      sizing: null,
      optionStopLoss: null,
      optionTarget1: null,
      optionTarget2: null,
      status: 'NO_TRADE',
      reasons: [
        `No verified liquid ${desiredSide} contracts matched spread <= ${maxSpreadPct}% and liquidity >= ${minLiquidityScore}.`,
      ],
    };
  }

  // Prefer closest to ATM that fits affordability and risk budget
  candidates.sort(
    (a, b) =>
      Math.abs(a.strike - snapshot.atmStrike) - Math.abs(b.strike - snapshot.atmStrike),
  );

  for (const contract of candidates) {
    // Premium stop/target derived from option premium structure (not copied from index points)
    const optionStopLoss = Number((contract.ltp * 0.8).toFixed(2));
    const optionTarget1 = Number((contract.ltp * 1.3).toFixed(2));
    const optionTarget2 = Number((contract.ltp * 1.55).toFixed(2));

    const sizing = calculatePositionSizing({
      index: snapshot.index,
      optionPremiumInr: contract.ltp,
      stopLossPremiumInr: optionStopLoss,
      targetPremiumInr: optionTarget1,
      lotSize: contract.lotSize,
      brokerFundsInr,
      currentDailyLossInr: 0,
      openPositionsCount: 0,
      tradesTodayCount: 0,
      currentIndexExposureInr: 0,
      slippagePct: 0.35,
      settings: riskSettings,
    });

    if (sizing.decision === 'ALLOW_TRADE') {
      return {
        selected: contract,
        sizing,
        optionStopLoss,
        optionTarget1,
        optionTarget2,
        status: 'SELECTED',
        reasons: [
          `Selected ${contract.tradingSymbol} (Strike ${contract.strike} ${contract.optionType}, Lot ${contract.lotSize}, Liquidity ${contract.liquidityScore}/100).`,
          `Risk-adjusted sizing: ${sizing.permissibleLots} lot(s) (${sizing.quantity} qty), est. risk ₹${sizing.potentialLossAtStopInr}.`,
        ],
      };
    }
  }

  return {
    selected: null,
    sizing: null,
    optionStopLoss: null,
    optionTarget1: null,
    optionTarget2: null,
    status: 'NO_TRADE',
    reasons: [
      `All liquid ${desiredSide} contracts failed affordability or risk-budget checks.`,
    ],
  };
}
