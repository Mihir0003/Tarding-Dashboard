# Project Status — Liquidity Intelligence V4.3

**Upgrade**: Global Market Data Accuracy, TradingView Parity & Installable Mobile PWA
**Repository**: `https://github.com/Mihir0003/Tarding-Dashboard.git` (`main`)
**Production Defaults**: `NEXT_PUBLIC_DEMO_MODE=false`, `LIVE_TRADING_ENABLED=false`

| Component | Status | Notes |
|---|---|---|
| Canonical Instrument Identity & Switch Reset | **WORKING** | Synchronous `canonicalInstrument` resolution + complete quote/candle/strategy state reset & request abort on switch; missing reference renders `N/A` cleanly |
| Reference Period Basis (`24H Change` vs `Daily (UTC)`) | **WORKING** | Separates Coinbase rolling 24h `open_24h` from `00:00 UTC` daily candle open & exposes `TradingView ↗` equivalent (`COINBASE:ETHUSD`, etc.) |
| High-Resolution Latency Telemetry (`performance.now()`) | **WORKING** | Measures median (`P50`), `P95`, event age, & connection latency in decimal ms (`< 0.1 ms` / `0.01 ms`) |
| Cross-Market Metadata & Cache Isolation | **WORKING** | Isolates exchange caches (`COINBASE` vs `KRAKEN`), spot Gold (`CMD:XAUUSD`) vs INR `MCX:GOLD` futures, and Forex decimal precision (`v42Accuracy.test.ts`) |
| Installable Mobile PWA (Android & iPhone) | **WORKING** | Web App Manifest (`/manifest.webmanifest`), PNG/SVG/maskable/Apple icons, network-only-financial `/sw.js`, `/offline.html`, Android install + iPhone Share guide (`PwaManager.tsx`), touch pinch chart, mobile bottom quick-nav (`TerminalShell.tsx`), background resume sync; physical Android/iPhone device install test pending user confirmation |
| Verification Suite & E2E | **WORKING** | `28/28` strategy Vitest, `21/21` frontend Vitest, `12/12` Pytest, `57/57` Next.js build, `7/7` Playwright E2E (including `320x568`–`768x1024` zero-overflow & PWA checks) |
