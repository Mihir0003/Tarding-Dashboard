# Original Pine Script Strategies

Place the two original Pine Script source files here before enabling Phase 2 Pine Script strategy logic:

1. `strategies/pine/liquidity-hunter.pine`
   - Strategy: **Liquidity Hunter | Clean Signals** by **ReubenMiles**
2. `strategies/pine/htf-sweep-cisd.pine`
   - Strategy: **HTF Sweep CISD Setups** by **WillyAlgoTrader v1.7.1**

## Policy

- Per project specification (Section 7), the exact TypeScript implementations of these two strategies must be derived only after inspecting the complete original Pine Script source files.
- Do not fabricate, guess, or substitute unrelated generic indicators as if they were the original scripts.
- Preserve original author attribution and verify licensing/redistribution permissions before committing third-party source code to a repository.
- Until these files are provided, the strategy engine returns an explicit `PENDING_PINE_SOURCE` status for `liquidity_hunter` and `htf_sweep_cisd` modes while keeping all infrastructure, standard technical indicators (VWAP, EMA 9/21/50/200, RSI, MACD, ATR, ADX, ORB, PDH/PDL), risk calculations, option-chain analytics, paper trading, and demo streams operational.
