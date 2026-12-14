# Project Status — Liquidity Intelligence V4.2

**Upgrade**: Market Data Accuracy, Canonical Instrument Synchronization & TradingView Parity Fix
**Repository**: `https://github.com/Mihir0003/Tarding-Dashboard.git` (`main`)
**Production Defaults**: `NEXT_PUBLIC_DEMO_MODE=false`, `LIVE_TRADING_ENABLED=false`

| Component | Status | Notes |
|---|---|---|
| Canonical Instrument Identity & Switch Reset | **WORKING** | Synchronous `canonicalInstrument` resolution + complete quote/candle/strategy state reset & request abort on switch; prevents BTCUSD title appearing for ETHUSD |
| Reference Period Basis (`24H Change` vs `Daily (UTC)`) | **WORKING** | Separates Coinbase rolling 24h `open_24h` from `00:00 UTC` daily candle open & exposes `TradingView ↗` equivalent (`COINBASE:ETHUSD`, etc.) |
| High-Resolution Latency Telemetry (`performance.now()`) | **WORKING** | Measures median (`P50`), `P95`, event age, & connection latency in decimal ms (`< 0.1 ms` / `0.011 ms` median verified live) |
| Exchange-Specific Cache Isolation & Fallback Sync | **WORKING** | Cache keys include `exchange`; WS failover triggers clean candle/stat reload |
| Verification Suite & E2E | **WORKING** | `28/28` strategy Vitest, `20/20` frontend Vitest, `12/12` Pytest, `56/56` Next.js build, `6/6` Playwright E2E |
