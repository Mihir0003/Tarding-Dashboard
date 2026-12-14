import {
  Candle,
  CapitalRiskSettings,
  ExecutionMode,
  ExtractedInstruction,
  OptionChainSnapshot,
  OrderTicket,
  PositionRecord,
  StreamSessionState,
  StrategyMode,
  TradeJournalEntry,
} from '@liquidity-intelligence/shared-types';
import { calculatePositionSizing, estimateOptionTradeCharges } from './riskEngine.js';
import { generateTradingSignal } from './signalEngine.js';

export interface StreamPaperExecutionInput {
  instruction: ExtractedInstruction;
  streamState: StreamSessionState;
  executionMode: ExecutionMode;
  strategyMode: StrategyMode;
  emergencyKillSwitch: boolean;
  optionChain: OptionChainSnapshot | null;
  candles: Candle[];
  riskSettings: CapitalRiskSettings;
  brokerFundsInr?: number;
  openPositions: PositionRecord[];
  pendingOrders: OrderTicket[];
  seenInstructionKeys: Set<string>;
  hasLiquidityHunterSource?: boolean;
  hasHtfSweepCisdSource?: boolean;
}

export interface StreamPaperExecutionResult {
  executed: boolean;
  outcome:
    | 'FILLED_PAPER_ENTRY'
    | 'PARTIAL_EXIT_BOOKED'
    | 'FULL_EXIT_BOOKED'
    | 'SL_MOVED_TO_BREAKEVEN'
    | 'SL_MODIFIED'
    | 'PENDING_ORDERS_CANCELLED'
    | 'BLOCKED';
  reason: string;
  newOrder?: OrderTicket;
  updatedPositions: PositionRecord[];
  updatedOrders: OrderTicket[];
  newJournalEntries: TradeJournalEntry[];
  crossCheckSummary?: string;
}

/**
 * Evaluates a validated stream instruction for automatic paper trading.
 * - Never triggers when streamState !== 'MONITORING' (blocks STREAM_ENDED, PAUSED, STOPPED)
 * - Never executes real-money live orders
 * - Cross-checks against technical strategy & Pine source guards in `hybrid` mode
 */
export function processStreamInstructionForPaperTrading(
  input: StreamPaperExecutionInput,
): StreamPaperExecutionResult {
  const {
    instruction,
    streamState,
    executionMode,
    strategyMode,
    emergencyKillSwitch,
    optionChain,
    candles,
    riskSettings,
    brokerFundsInr,
    openPositions,
    pendingOrders,
    seenInstructionKeys,
    hasLiquidityHunterSource,
    hasHtfSweepCisdSource,
  } = input;

  const updatedPositions = openPositions.map((p) => ({ ...p }));
  const updatedOrders = pendingOrders.map((o) => ({ ...o }));
  const newJournalEntries: TradeJournalEntry[] = [];

  if (emergencyKillSwitch) {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: 'Emergency trading kill switch is active.',
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (executionMode !== 'PAPER_TRADING') {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason:
        executionMode === 'MONITOR_ONLY'
          ? 'Monitor Only mode: stream instruction logged without paper execution.'
          : 'Unattended live execution from stream instructions is prohibited.',
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (streamState !== 'MONITORING') {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: `Stream state is ${streamState}; new stream-derived entries are blocked.`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (instruction.validationStatus !== 'VALID') {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: `Instruction status is ${instruction.validationStatus}: ${instruction.rejectionReasons.join(' ')}`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  // Position management actions (exit, partial exit, breakeven, SL modify, cancel)
  if (instruction.action === 'MOVE_SL_BREAKEVEN') {
    if (updatedPositions.length === 0) {
      return {
        executed: false,
        outcome: 'BLOCKED',
        reason: 'No open paper positions to move SL to breakeven.',
        updatedPositions,
        updatedOrders,
        newJournalEntries,
      };
    }
    for (const pos of updatedPositions) {
      pos.stopLoss = pos.averageEntryPrice;
    }
    return {
      executed: true,
      outcome: 'SL_MOVED_TO_BREAKEVEN',
      reason: `Moved SL to breakeven on ${updatedPositions.length} open paper position(s).`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (instruction.action === 'MODIFY_SL' && instruction.stopLoss !== null) {
    if (updatedPositions.length === 0) {
      return {
        executed: false,
        outcome: 'BLOCKED',
        reason: 'No open paper positions for SL update.',
        updatedPositions,
        updatedOrders,
        newJournalEntries,
      };
    }
    for (const pos of updatedPositions) {
      pos.stopLoss = instruction.stopLoss;
    }
    return {
      executed: true,
      outcome: 'SL_MODIFIED',
      reason: `Updated SL to ₹${instruction.stopLoss} on open paper position(s).`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (instruction.action === 'CANCEL_ORDER') {
    let cancelled = 0;
    for (const ord of updatedOrders) {
      if (ord.status === 'AWAITING_CONFIRMATION' || ord.status === 'OPEN') {
        ord.status = 'CANCELLED';
        ord.updatedAtUtc = new Date().toISOString();
        cancelled += 1;
      }
    }
    return {
      executed: cancelled > 0,
      outcome: cancelled > 0 ? 'PENDING_ORDERS_CANCELLED' : 'BLOCKED',
      reason: cancelled > 0 ? `Cancelled ${cancelled} pending paper order(s).` : 'No pending orders to cancel.',
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (instruction.action === 'PARTIAL_EXIT' || instruction.action === 'EXIT') {
    if (updatedPositions.length === 0) {
      return {
        executed: false,
        outcome: 'BLOCKED',
        reason: 'No open paper positions to exit.',
        updatedPositions,
        updatedOrders,
        newJournalEntries,
      };
    }
    const targetPos = updatedPositions[0];
    const exitQty =
      instruction.action === 'EXIT'
        ? targetPos.remainingQuantity
        : Math.min(
            targetPos.remainingQuantity,
            Math.max(1, Math.floor(targetPos.remainingQuantity / targetPos.lotSize / 2)) *
              targetPos.lotSize,
          );
    const fillPrice = targetPos.currentMarketPrice;
    const grossPnl = (fillPrice - targetPos.averageEntryPrice) * exitQty;
    const chargesObj = estimateOptionTradeCharges(
      targetPos.averageEntryPrice * exitQty,
      fillPrice * exitQty,
    );
    const totalCharges = Number(
      (chargesObj.brokerageInr + chargesObj.taxesAndChargesInr).toFixed(2),
    );
    targetPos.remainingQuantity -= exitQty;
    targetPos.realizedPnlInr = Number((targetPos.realizedPnlInr + grossPnl - totalCharges).toFixed(2));
    if (instruction.action === 'PARTIAL_EXIT') {
      targetPos.targetStatus = 'PARTIAL_BOOKED';
    }
    newJournalEntries.push({
      journalId: `jrnl-stream-${Date.now()}`,
      tradeDateIst: new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10),
      brokerId: 'mock',
      executionMode: 'PAPER_TRADING',
      strategySource: strategyMode,
      index: targetPos.index,
      contract: targetPos.tradingSymbol,
      entryTimeUtc: targetPos.openedAtUtc,
      exitTimeUtc: new Date().toISOString(),
      quantity: exitQty,
      entryPremium: targetPos.averageEntryPrice,
      exitPremium: fillPrice,
      stopLoss: targetPos.stopLoss,
      targets: [targetPos.target1 ?? 0, targetPos.target2 ?? 0].filter(Boolean),
      realizedPnlInr: Number((grossPnl - totalCharges).toFixed(2)),
      chargesInr: totalCharges,
      signalEvidence: [`Stream ${instruction.action}: "${instruction.evidenceExcerpt}"`],
      transcriptExcerpt: instruction.evidenceExcerpt,
      exitReason: instruction.action,
      executionStatus: 'FILLED',
      notes: 'Simulated stream-triggered paper exit.',
      isSimulated: true,
    });
    const remaining = updatedPositions.filter((p) => p.remainingQuantity > 0);
    return {
      executed: true,
      outcome: instruction.action === 'EXIT' ? 'FULL_EXIT_BOOKED' : 'PARTIAL_EXIT_BOOKED',
      reason: `Executed ${instruction.action} for ${exitQty} qty of ${targetPos.tradingSymbol} @ ₹${fillPrice}.`,
      updatedPositions: remaining,
      updatedOrders,
      newJournalEntries,
    };
  }

  // Entry action (BUY CE / BUY PE)
  if (instruction.action !== 'BUY' || !instruction.index || !instruction.strike || !instruction.optionType) {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: 'Only verified BUY CE / BUY PE option entries are permitted.',
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (strategyMode === 'technical_combined' || strategyMode === 'technical_liquidity_hunter' || strategyMode === 'technical_htf_cisd') {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: `Strategy mode is ${strategyMode}; YouTube stream entries are ignored.`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  const dedupKey = `${instruction.index}:${instruction.strike}:${instruction.optionType}:${instruction.entryPremium ?? 'MKT'}`;
  if (seenInstructionKeys.has(dedupKey)) {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: `Duplicate stream entry blocked for ${dedupKey}.`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  if (!optionChain || optionChain.freshness === 'STALE') {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: 'Verified fresh option chain unavailable.',
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  const matchedRow = optionChain.rows.find((r) => r.strike === instruction.strike);
  const contract = instruction.optionType === 'CE' ? matchedRow?.ce : matchedRow?.pe;
  if (!contract || !contract.verified) {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: `Contract ${instruction.index} ${instruction.strike} ${instruction.optionType} not found or unverified in option chain.`,
      updatedPositions,
      updatedOrders,
      newJournalEntries,
    };
  }

  // Hybrid cross-check against technical / Pine engine
  let crossCheckSummary = 'YouTube-only stream validation passed.';
  if (strategyMode === 'hybrid') {
    const techSignal = generateTradingSignal({
      index: instruction.index,
      timeframe: '5m',
      strategyMode: 'hybrid',
      candles,
      dataFreshness: optionChain.freshness,
      optionChain,
      riskSettings,
      brokerFundsInr,
      latestStreamInstruction: instruction,
      hasLiquidityHunterSource,
      hasHtfSweepCisdSource,
    });
    const desiredDir = instruction.optionType === 'CE' ? 'UP' : 'DOWN';
    if (techSignal.marketDirection !== desiredDir) {
      return {
        executed: false,
        outcome: 'BLOCKED',
        reason: `Hybrid cross-check rejected stream ${instruction.optionType} entry: technical direction is ${techSignal.marketDirection} (${techSignal.conflictingEvidence.join(' ')})`,
        updatedPositions,
        updatedOrders,
        newJournalEntries,
        crossCheckSummary: techSignal.conflictingEvidence.join(' | '),
      };
    }
    crossCheckSummary = `Hybrid cross-check aligned (${techSignal.marketDirection}, Confluence ${techSignal.confluenceScore.score}/100).`;
  }

  const entryPrice = instruction.entryPremium ?? contract.ltp;
  const stopLoss = instruction.stopLoss ?? Number((entryPrice * 0.8).toFixed(2));
  const target1 = instruction.targets[0] ?? Number((entryPrice * 1.3).toFixed(2));
  const target2 = instruction.targets[1] ?? Number((entryPrice * 1.55).toFixed(2));

  const sizing = calculatePositionSizing({
    index: instruction.index,
    optionPremiumInr: entryPrice,
    stopLossPremiumInr: stopLoss,
    targetPremiumInr: target1,
    lotSize: contract.lotSize,
    brokerFundsInr,
    currentDailyLossInr: 0,
    openPositionsCount: updatedPositions.length,
    tradesTodayCount: 0,
    currentIndexExposureInr: 0,
    slippagePct: 0.35,
    settings: riskSettings,
  });

  if (sizing.decision === 'NO_TRADE' || sizing.permissibleLots < 1) {
    return {
      executed: false,
      outcome: 'BLOCKED',
      reason: sizing.blockedReason ?? 'Risk sizing returned 0 permissible lots.',
      updatedPositions,
      updatedOrders,
      newJournalEntries,
      crossCheckSummary,
    };
  }

  seenInstructionKeys.add(dedupKey);
  const nowIso = new Date().toISOString();
  const fillPrice = Number((entryPrice * 1.0035).toFixed(2)); // Simulated 0.35% slippage
  const estCharges = Number(
    (sizing.estimatedBrokerageInr + sizing.estimatedTaxesAndChargesInr).toFixed(2),
  );

  const newOrder: OrderTicket = {
    orderId: `ord-stream-${Date.now()}`,
    brokerOrderId: `MOCK-STR-${Math.floor(1000 + Math.random() * 9000)}`,
    idempotencyKey: `idem-stream-${instruction.instructionId}`,
    brokerId: 'mock',
    executionMode: 'PAPER_TRADING',
    strategySource: strategyMode,
    side: 'BUY',
    index: instruction.index,
    exchange: contract.exchange,
    tradingSymbol: contract.tradingSymbol,
    instrumentToken: contract.instrumentToken,
    strike: contract.strike,
    expiry: contract.expiry,
    optionType: contract.optionType,
    lots: sizing.permissibleLots,
    lotSize: contract.lotSize,
    quantity: sizing.quantity,
    filledQuantity: sizing.quantity,
    averageFillPrice: fillPrice,
    orderType: 'LIMIT',
    limitPrice: entryPrice,
    triggerPrice: null,
    stopLoss,
    target1,
    target2,
    status: 'FILLED',
    approvalHash: `stream-paper-${instruction.instructionId}`,
    confirmationExpiresAtUtc: nowIso,
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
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
    estimatedChargesInr: estCharges,
    rejectionReason: null,
    isSimulated: true,
  };

  updatedOrders.unshift(newOrder);
  updatedPositions.unshift({
    positionId: `pos-stream-${Date.now()}`,
    brokerId: 'mock',
    executionMode: 'PAPER_TRADING',
    strategySource: strategyMode,
    index: instruction.index,
    exchange: contract.exchange,
    tradingSymbol: contract.tradingSymbol,
    instrumentToken: contract.instrumentToken,
    strike: contract.strike,
    expiry: contract.expiry,
    optionType: contract.optionType,
    lotSize: contract.lotSize,
    filledQuantity: sizing.quantity,
    remainingQuantity: sizing.quantity,
    averageEntryPrice: fillPrice,
    currentMarketPrice: contract.ltp,
    unrealizedPnlInr: Number(((contract.ltp - fillPrice) * sizing.quantity).toFixed(2)),
    realizedPnlInr: 0,
    stopLoss,
    stopLossStatus: 'SOFTWARE_MONITORED',
    target1,
    target2,
    targetStatus: 'PENDING',
    openedAtUtc: nowIso,
    isSimulated: true,
  });

  return {
    executed: true,
    outcome: 'FILLED_PAPER_ENTRY',
    reason: `Simulated paper fill: BUY ${sizing.quantity} ${contract.tradingSymbol} @ ₹${fillPrice} (est. charges ₹${estCharges}).`,
    newOrder,
    updatedPositions,
    updatedOrders,
    newJournalEntries,
    crossCheckSummary,
  };
}
