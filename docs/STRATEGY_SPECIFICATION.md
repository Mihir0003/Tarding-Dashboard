# Strategy Specification

## Primary Strategies (Awaiting Original Pine Scripts)

1. **Liquidity Hunter | Clean Signals** by **ReubenMiles** (`strategies/pine/liquidity-hunter.pine`)
2. **HTF Sweep CISD Setups v1.7.1** by **WillyAlgoTrader** (`strategies/pine/htf-sweep-cisd.pine`)

Per project rules, neither strategy has been fabricated. Until the original `.pine` files are placed in `strategies/pine/`, `technical_liquidity_hunter` and `technical_htf_cisd` return `PENDING_PINE_SOURCE` and `NO_TRADE`.

## Implemented Deterministic Modules (`packages/strategy-engine`)

- **Indicators (`indicators.ts`)**:
  - EMA 9, 21, 50, 200
  - Session-anchored VWAP (Asia/Kolkata day reset; returns `null` & `vwapAvailable: false` when volume is missing/zero)
  - RSI(14), ATR(14), MACD(12,26,9), ADX(14)
  - Previous Day High/Low (PDH/PDL) in IST
  - Opening Range Breakout (ORB, 09:15–09:30 IST)
  - Strictly causal Swing Pivots (`confirmedAtIndex = i + swingLength`, closed bars only)
  - Causal 3-bar Fair Value Gaps (FVG)
- **Signal Engine (`signalEngine.ts`)**:
  - Generates `STRONG_BUY_CE`, `BUY_CE`, `STRONG_BUY_PE`, `BUY_PE`, `WAIT`, `NO_TRADE`, etc.
  - Confluence scores are explicitly tagged `RULE_BASED_CONFLUENCE_NOT_PROBABILITY`.
  - Blocks signals on `STALE` data.
- **Backtester (`backtester.ts`)**:
  - Causal bar-by-bar evaluation; assumes conservative SL-before-TP intrabar order.
  - Clearly distinguishes `UNDERLYING_INDEX_REPLAY` from `OPTION_CONTRACT_REPLAY`.
