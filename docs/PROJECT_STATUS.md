# Project Status — Liquidity Intelligence V5.2

**Upgrade**: Strict Exchange Mode, Active Fallback Synchronization, Mobile PWA & Multi-Broker Execution
**Repository**: `https://github.com/Mihir0003/Tarding-Dashboard.git` (`main`)
**Production Defaults**: `NEXT_PUBLIC_DEMO_MODE=false`, `LIVE_TRADING_ENABLED=false`

| Component | Status | Notes |
|---|---|---|
| Strict Exchange Mode & Active Fallback Sync (`V5.2`) | **WORKING** | Defaults to `STRICT_EXCHANGE` when exchange selected; separates requested vs active exchange across UI, REST routes, candles, strategy, and `TradingView ↗` links; Coinbase WS subscribes to `ticker` + `heartbeat` (122s continuous test, 0 disconnects) |
| Groww & Angel One Official Adapters & Vault | **AUTHENTICATION_REQUIRED** | Strictly verified API status (`CONNECTED_READ_ONLY` / `CONNECTED_TRADING` only after `/v1/margins/detail/user` or `/getRMS` succeeds); encrypted AES-256-GCM token vault (`credentialVault.ts`); SHA-256 Groww checksum exchange & CSV master (`groww.ts`); Angel One TOTP `loginByPassword` + ScripMaster (`angelOne.ts`) |
| Multi-Broker Connection UI (`/brokers`) & Connection Tester | **WORKING** | Separate Groww & Angel One cards, `Connect`/`Reconnect`/`Disconnect`/`Test Connection` (`/api/brokers/test`), masked account ID, funds/margin, session expiry, Setup Guide, 10-point compliance gate |
| LI Trading Terminal (`/terminal`), Order Book (`/orders`), Positions (`/positions`) | **WORKING** | BUY & SELL exit execution, `LIMIT`/`MARKET`/`SL`/`SL-M`, `NRML`/`CARRYFORWARD`/`MIS`, charge-boundary risk sizing, live broker cancel/modify forwarding, authoritative broker order/position sync, exit-quantity guard blocking naked shorts |
| Global Market Accuracy & Real-Time Streaming | **WORKING** | Synchronous canonical identity, exchange-isolated caches, high-res latency, `N/A` missing ref handling |
| Installable Mobile PWA | **WORKING** | Manifest, PNG/SVG/Apple icons, network-only-financial SW, Android/iPhone install UX, touch chart, quick nav (Playwright mobile verified; physical device pending) |
| Verification Suite | **WORKING** | `28/28` strategy Vitest, `24/24` frontend Vitest, `12/12` Pytest, `56/56` Next.js static routes + `/api/brokers/test`, `7/7` Playwright E2E |
