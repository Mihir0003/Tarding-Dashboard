import {
  BacktestRequest,
  BacktestRequestSchema,
  BacktestResult,
  BacktestTrade,
  Candle,
} from '@liquidity-intelligence/shared-types';
import { computeATR, computeEMA, computeRSI } from './indicators.js';
import { getPineStrategyRequirements } from './pineGuards.js';
import { estimateOptionTradeCharges } from './riskEngine.js';

export interface RunBacktestParams {
  request: BacktestRequest;
  candles: Candle[];
  hasLiquidityHunterSource?: boolean;
  hasHtfSweepCisdSource?: boolean;
}

/**
 * Causal historical replay engine.
 * - Never peeks ahead of bar `i`
 * - Uses conservative intrabar fill ordering: Stop-Loss is assumed to fill before Target if both are touched on the same candle
 * - Explicitly blocks original Pine Script modes until original `.pine` files are provided
 */
export function runBacktest(params: RunBacktestParams): BacktestResult {
  const req = BacktestRequestSchema.parse(params.request);
  const candles = params.candles.filter((c) => c.isClosed);
  const runId = `bt-${req.index.replace(/\s+/g, '')}-${req.timeframe}-${Date.now()}`;
  const pineReqs = getPineStrategyRequirements({
    hasLiquidityHunterSource: params.hasLiquidityHunterSource,
    hasHtfSweepCisdSource: params.hasHtfSweepCisdSource,
  });

  const dataSourceType = req.isOptionContractBacktest
    ? 'OPTION_CONTRACT_REPLAY'
    : 'UNDERLYING_INDEX_REPLAY';
  const disclosure = req.isOptionContractBacktest
    ? 'Option-contract backtest using historical option prices with estimated charges & slippage. Past results do not guarantee future profitability.'
    : 'Underlying index historical replay (NOT actual option-contract returns; option Greeks, theta decay, and IV shifts are excluded). Past results do not guarantee future profitability.';

  if (
    (req.strategyMode === 'technical_liquidity_hunter' &&
      pineReqs.liquidity_hunter.status === 'PENDING_PINE_SOURCE') ||
    (req.strategyMode === 'technical_htf_cisd' &&
      pineReqs.htf_sweep_cisd.status === 'PENDING_PINE_SOURCE')
  ) {
    const missing =
      req.strategyMode === 'technical_liquidity_hunter'
        ? pineReqs.liquidity_hunter.message
        : pineReqs.htf_sweep_cisd.message;
    return {
      runId,
      index: req.index,
      timeframe: req.timeframe,
      strategyMode: req.strategyMode,
      status: 'BLOCKED_MISSING_PINE_SOURCE',
      blockedReason: missing,
      dataSourceType,
      disclosure,
      metrics: {
        totalTrades: 0,
        winningTrades: 0,
        losingTrades: 0,
        winRatePct: 0,
        netPnlInr: 0,
        grossProfitInr: 0,
        grossLossInr: 0,
        profitFactor: 0,
        maxDrawdownInr: 0,
        maxDrawdownPct: 0,
        averageRMultiple: 0,
        expectancyInr: 0,
        maxConsecutiveLosses: 0,
        totalChargesInr: 0,
        totalSlippageInr: 0,
      },
      equityCurve: [],
      trades: [],
    };
  }

  const closes = candles.map((c) => c.close);
  const ema9 = computeEMA(closes, 9);
  const ema21 = computeEMA(closes, 21);
  const rsi14 = computeRSI(closes, 14);
  const atr14 = computeATR(candles, 14);

  const trades: BacktestTrade[] = [];
  let equity = req.initialCapitalInr;
  let peakEquity = equity;
  let maxDrawdownInr = 0;
  let maxDrawdownPct = 0;
  const equityCurve: BacktestResult['equityCurve'] = [];

  let activePos: {
    side: 'LONG_INDEX' | 'SHORT_INDEX';
    entryPrice: number;
    entryTimeUtc: string;
    stopLoss: number;
    target: number;
    quantity: number;
    riskPerUnit: number;
  } | null = null;

  for (let i = 25; i < candles.length; i++) {
    const bar = candles[i];
    const barTimeUtc = new Date(bar.time * 1000).toISOString();

    if (activePos) {
      let exitPrice: number | null = null;
      let exitReason: BacktestTrade['exitReason'] | null = null;

      if (activePos.side === 'LONG_INDEX') {
        // Conservative assumption: check SL before Target if both fall inside candle range
        if (bar.low <= activePos.stopLoss) {
          exitPrice = activePos.stopLoss;
          exitReason = 'STOP_LOSS';
        } else if (bar.high >= activePos.target) {
          exitPrice = activePos.target;
          exitReason = 'TARGET_1';
        }
      } else {
        if (bar.high >= activePos.stopLoss) {
          exitPrice = activePos.stopLoss;
          exitReason = 'STOP_LOSS';
        } else if (bar.low <= activePos.target) {
          exitPrice = activePos.target;
          exitReason = 'TARGET_1';
        }
      }

      if (exitPrice !== null && exitReason !== null) {
        const rawDiff =
          activePos.side === 'LONG_INDEX'
            ? exitPrice - activePos.entryPrice
            : activePos.entryPrice - exitPrice;
        const grossPnlInr = Number((rawDiff * activePos.quantity).toFixed(2));
        const buyTurn = activePos.entryPrice * activePos.quantity;
        const sellTurn = exitPrice * activePos.quantity;
        const charges = estimateOptionTradeCharges(
          buyTurn,
          sellTurn,
          req.brokeragePerOrderInr,
        );
        const chargesInr = Number((charges.brokerageInr + charges.taxesAndChargesInr).toFixed(2));
        const slippageInr = Number(
          (((buyTurn + sellTurn) * req.slippageBps) / 10000).toFixed(2),
        );
        const netPnlInr = Number((grossPnlInr - chargesInr - slippageInr).toFixed(2));
        const riskTotal = activePos.riskPerUnit * activePos.quantity;
        const rMultiple = riskTotal > 0 ? Number((netPnlInr / riskTotal).toFixed(2)) : 0;

        equity = Number((equity + netPnlInr).toFixed(2));
        if (equity > peakEquity) peakEquity = equity;
        const dd = Number((peakEquity - equity).toFixed(2));
        if (dd > maxDrawdownInr) {
          maxDrawdownInr = dd;
          maxDrawdownPct = peakEquity > 0 ? Number(((dd / peakEquity) * 100).toFixed(2)) : 0;
        }

        trades.push({
          tradeId: `bt-tr-${trades.length + 1}`,
          entryTimeUtc: activePos.entryTimeUtc,
          exitTimeUtc: barTimeUtc,
          side: activePos.side,
          entryPrice: activePos.entryPrice,
          exitPrice,
          stopLoss: activePos.stopLoss,
          target: activePos.target,
          quantity: activePos.quantity,
          grossPnlInr,
          chargesInr,
          slippageInr,
          netPnlInr,
          rMultiple,
          exitReason,
        });

        activePos = null;
      }
    }

    // Entry evaluation strictly at bar `i` close (no look-ahead)
    if (!activePos) {
      const e9 = ema9[i];
      const e21 = ema21[i];
      const prevE9 = ema9[i - 1];
      const prevE21 = ema21[i - 1];
      const r = rsi14[i];
      const a = atr14[i];

      if (e9 !== null && e21 !== null && prevE9 !== null && prevE21 !== null && r !== null && a !== null && a > 0) {
        const bullCross = prevE9 <= prevE21 && e9 > e21 && r > 50;
        const bearCross = prevE9 >= prevE21 && e9 < e21 && r < 50;
        const riskDist = Number((a * 1.2).toFixed(2));
        const quantity = Math.max(1, Math.floor(req.riskPerTradeInr / riskDist));

        if (bullCross) {
          activePos = {
            side: 'LONG_INDEX',
            entryPrice: bar.close,
            entryTimeUtc: barTimeUtc,
            stopLoss: Number((bar.close - riskDist).toFixed(2)),
            target: Number((bar.close + riskDist * 1.8).toFixed(2)),
            quantity,
            riskPerUnit: riskDist,
          };
        } else if (bearCross) {
          activePos = {
            side: 'SHORT_INDEX',
            entryPrice: bar.close,
            entryTimeUtc: barTimeUtc,
            stopLoss: Number((bar.close + riskDist).toFixed(2)),
            target: Number((bar.close - riskDist * 1.8).toFixed(2)),
            quantity,
            riskPerUnit: riskDist,
          };
        }
      }
    }

    equityCurve.push({
      timestampUtc: barTimeUtc,
      equityInr: equity,
      drawdownInr: Number((peakEquity - equity).toFixed(2)),
    });
  }

  const winning = trades.filter((t) => t.netPnlInr > 0);
  const losing = trades.filter((t) => t.netPnlInr <= 0);
  const grossProfitInr = Number(winning.reduce((s, t) => s + t.netPnlInr, 0).toFixed(2));
  const grossLossInr = Number(
    Math.abs(losing.reduce((s, t) => s + t.netPnlInr, 0)).toFixed(2),
  );
  const netPnlInr = Number(trades.reduce((s, t) => s + t.netPnlInr, 0).toFixed(2));

  let maxConsecLosses = 0;
  let curConsec = 0;
  for (const t of trades) {
    if (t.netPnlInr <= 0) {
      curConsec += 1;
      if (curConsec > maxConsecLosses) maxConsecLosses = curConsec;
    } else {
      curConsec = 0;
    }
  }

  const totalTrades = trades.length;
  const winRatePct = totalTrades > 0 ? Number(((winning.length / totalTrades) * 100).toFixed(2)) : 0;
  const profitFactor =
    grossLossInr > 0 ? Number((grossProfitInr / grossLossInr).toFixed(2)) : grossProfitInr > 0 ? 99 : 0;
  const averageRMultiple =
    totalTrades > 0
      ? Number((trades.reduce((s, t) => s + t.rMultiple, 0) / totalTrades).toFixed(2))
      : 0;
  const expectancyInr = totalTrades > 0 ? Number((netPnlInr / totalTrades).toFixed(2)) : 0;

  return {
    runId,
    index: req.index,
    timeframe: req.timeframe,
    strategyMode: req.strategyMode,
    status: 'COMPLETED',
    blockedReason: null,
    dataSourceType,
    disclosure,
    metrics: {
      totalTrades,
      winningTrades: winning.length,
      losingTrades: losing.length,
      winRatePct,
      netPnlInr,
      grossProfitInr,
      grossLossInr,
      profitFactor,
      maxDrawdownInr,
      maxDrawdownPct,
      averageRMultiple,
      expectancyInr,
      maxConsecutiveLosses: maxConsecLosses,
      totalChargesInr: Number(trades.reduce((s, t) => s + t.chargesInr, 0).toFixed(2)),
      totalSlippageInr: Number(trades.reduce((s, t) => s + t.slippageInr, 0).toFixed(2)),
    },
    equityCurve,
    trades,
  };
}
