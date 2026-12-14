# Known Limitations

1. **Missing Original Pine Script Source Files**:
   - `strategies/pine/liquidity-hunter.pine` (*Liquidity Hunter | Clean Signals* by ReubenMiles) and `strategies/pine/htf-sweep-cisd.pine` (*HTF Sweep CISD Setups* by WillyAlgoTrader v1.7.1) are not present in the repository. Exact Pine logic is not fabricated; those modes remain explicitly blocked (`PENDING_PINE_SOURCE`).
2. **Demo / Simulated Market Data**:
   - Without live Groww or Angel One credentials, all quotes, candles, option chains, and global intelligence figures come from the deterministic Demo generator and are explicitly labelled `DEMO` / `isSimulated: true`.
3. **YouTube Audio / Caption Access**:
   - Embedding a public YouTube stream does not expose raw audio or live caption APIs. Automated audio/caption extraction requires an authorized external transcription or creator feed.
4. **Live Broker Execution Locked**:
   - `LIVE_TRADING_ENABLED` defaults to `false`. Live orders require verified broker API access (Groww API subscription if applicable; Angel One SmartAPI + TOTP + whitelisted static IP) and regulatory compliance verification.
5. **In-Memory Demo State**:
   - When running without Supabase credentials (`NEXT_PUBLIC_DEMO_MODE=true`), server-side paper orders, positions, and stream events live in process memory (`globalThis`) and reset on server restart. Connecting Supabase persists state across restarts.
