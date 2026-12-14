# Strategy Specification

## Primary Strategies (Awaiting Original Pine Scripts)

1. **Liquidity Hunter | Clean Signals** by **ReubenMiles** (`strategies/pine/liquidity-hunter.pine`)
2. **HTF Sweep CISD Setups v1.7.1** by **WillyAlgoTrader** (`strategies/pine/htf-sweep-cisd.pine`)

Both `.pine` files are currently missing from `strategies/pine/`. Per project rules, neither proprietary strategy is fabricated; `technical_liquidity_hunter` and `technical_htf_cisd` remain explicitly guarded (`PENDING_PINE_SOURCE` / `NO_TRADE`) until the original source files are provided.

## Implemented Deterministic Modules (`packages/strategy-engine`)

- **Multi-Timeframe & Market Structure (`marketStructure.ts`)**:
  - `aggregateCandles`: aggregates lower-timeframe closed candles into `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`, or `1w` IST-aligned OHLC buckets.
  - Causal liquidity sweeps (`detectLiquiditySweeps`): wick sweeps + reclaim/rejection closes against previously confirmed swing pivots.
  - ATR displacement, Order Blocks, Breaker Blocks, CISD (Change in State of Delivery), Fair Value Gaps (FVG), and Inverse Fair Value Gaps (IFVG).
  - Entry lifecycle state machine (`evaluateEntryLifecycle`): `PENDING_LIMIT` → `FILLED` / `INVALIDATED` / `EXPIRED` + break-even SL move after Target 1.
- **Indicators (`indicators.ts`)**:
  - EMA 9, 21, 50, 200; session-anchored VWAP (returns `null` when valid volume is absent); RSI(14); ATR(14); MACD; ADX(14); IST PDH/PDL; ORB; causal swing pivots.
- **Combined Signal Engine (`signalEngine.ts`)**:
  - Integrates LTF + HTF alignment, structural detections, configurable `IndicatorConfig` filters, option-chain validation, capital/risk sizing (`optionCandidate`), and `RULE_BASED_CONFLUENCE_NOT_PROBABILITY` scoring.
  - Ignores unclosed tail candles (`isClosed: false`), blocks `STALE` data, and resolves conflicting LTF/HTF or stream signals to `UNCERTAIN` / `WAIT`.
- **Causal Backtester (`backtester.ts`)**:
  - Bar-by-bar replay with conservative SL-before-TP intrabar order and explicit `UNDERLYING_INDEX_REPLAY` vs `OPTION_CONTRACT_REPLAY` disclosure.
