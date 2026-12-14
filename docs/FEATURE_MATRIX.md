# Final Feature Matrix (Phase 2 Verified)

Status legend:
- **WORKING**: Verified end-to-end in code, unit/contract tests, production build, and/or Playwright browser suite.
- **SIMULATED**: Explicitly operating on synthetic/paper data (`isSimulated: true`, `DEMO` badge) isolated from real broker ledgers.
- **PARTIALLY_IMPLEMENTED**: Core engine, persistence/worker, or adapter implemented; live execution or external service activation awaits user credentials, Pine sources, or account login.
- **BLOCKED**: Cannot execute live against external service due to missing credentials, missing third-party source files, Vercel CLI login, or paid-plan approval.

| Area / Feature | Status | Details & Evidence |
|---|---|---|
| Single-User Auth & CSRF / Rate Limiting | **WORKING** | HMAC-SHA256 HttpOnly cookie (`auth.ts`), strict production secret check, same-origin CSRF check (`http.ts`), `/login` verified in Playwright |
| 16-Page Navigation & Responsive Terminal UI | **WORKING** | All 16 routes + `/login` built (`56/56`), dark/light theme, mobile drawer (`390x844`) verified in Playwright (`4/4`) |
| TradingView Candlestick Charts & Overlays | **WORKING** | `lightweight-charts` `<canvas>`, `1m`–`1w` TFs, fullscreen, toggleable EMAs/VWAP/Pivots/PDH-PDL/ORB/Sweeps/CISD/OB/Breaker/FVG/IFVG |
| Multi-Timeframe Aggregation & Causal Structure | **WORKING** | `aggregateCandles`, causal pivots, sweeps, CISD, OB, Breaker, FVG/IFVG, entry lifecycle (`24/24` strategy unit tests) |
| Combined Technical Strategy & Filters | **WORKING** | Configurable EMA/VWAP/RSI/ADX/PDH-PDL/VIX, unclosed-bar guard, `STALE` guard, conflicting TF/stream resolution |
| Capital & Risk Engine + Order Concurrency Lock | **WORKING** | `withConcurrencyLock('order-execution', ...)` serializes preview/confirm (`phase2.test.ts`), atomic SQL RPC `reserve_order_idempotency` added, naked short disabled |
| Safe Live/Demo Isolation (`DATA_UNAVAILABLE`) | **WORKING** | Live provider failures return HTTP `503 DATA_UNAVAILABLE`, strategy `NO_TRADE` + `STALE`, never silent demo fallback (`phase2.test.ts`) |
| Option-Chain Contract Validation | **WORKING** (w/ **SIMULATED** demo chain) | Validates verified symbol, liquidity, bid-ask spread, affordability; live feed integrates Angel One ScripMaster + `quote` FULL API |
| Backtesting Engine | **WORKING** (w/ **SIMULATED** demo data) | Causal replay, conservative SL-before-TP intrabar fills, index-vs-option disclosure |
| Trade Journal, CSV Export & Daily Reports | **WORKING** | Strategy & execution-mode filters, RFC 4180 CSV export, dynamic strategy breakdown in `/api/reports/daily` + Python post-market snapshot |
| AI Trading Assistant (Deterministic + OpenAI-Compatible) | **WORKING** | Tool-grounded EN/HI/Hinglish assistant with dual-index scan (`toolCallsUsed` verified in `phase2.test.ts`); optional LLM synthesis via `AI_PROVIDER_API_KEY` |
| YouTube Player, URL Inspector & Visual Frame Check | **WORKING** | `POST /api/stream/inspect` (host validation, oEmbed, optional YouTube Data API v3, latency) + `POST /api/stream/visual-frame` (`canAuthorizeRealMoneyOrder: false`) + Hindi/Hinglish extractor |
| Streaming Audio STT & Live Captions | **PARTIALLY_IMPLEMENTED** | `OpenAICompatibleSTTProvider` & `AuthorizedStreamProvider` ready; public YouTube embeds do not expose raw audio/captions without external authorized feed + `AI_PROVIDER_API_KEY` |
| Persistent FastAPI Continuous Market Monitor | **WORKING** | `ContinuousMarketMonitor` (`09:15–15:30 IST`), `lifespan` async loop, heartbeat, independent reconciliation when stream ends, daily report + disk recovery (`11/11` Pytest) |
| Paper Trading Simulator (`MockBroker`) | **SIMULATED** | Realistic 0.35% slippage, estimated charges, partial/full exit, BE & trailing SL, MockBroker funds/margin reconciliation |
| Live Market Quotes, Candles & Global Intel | **SIMULATED** (Demo default) | Explicitly isolated Demo feed when `activeMarketDataProvider === 'mock'`; returns `503 DATA_UNAVAILABLE` otherwise until credentials configured |
| Liquidity Hunter (`liquidity-hunter.pine`) | **BLOCKED** | Original `.pine` file missing from `strategies/pine/`; guarded as `PENDING_PINE_SOURCE` / `NO_TRADE` |
| HTF Sweep CISD (`htf-sweep-cisd.pine`) | **BLOCKED** | Original `.pine` file missing from `strategies/pine/`; guarded as `PENDING_PINE_SOURCE` / `NO_TRADE` |
| Groww Trade API v1 & Angel One SmartAPI | **PARTIALLY_IMPLEMENTED** / **BLOCKED** | Complete official endpoints (`getOrders`, `getTradeBook`, `getAccountProfile`, Angel One `getCandles` + `getOptionChain`), `BrokerCapabilities` UI gating (`Trail SL` disabled when unsupported); live calls await env credentials & static IP |
| Controlled Live Order Execution | **BLOCKED** (Intentionally Locked) | `LIVE_TRADING_ENABLED=false` kill switch active; requires broker auth, SEBI static IP, market session, and explicit approval hash |
| Supabase PostgreSQL Persistence | **PARTIALLY_IMPLEMENTED** / **BLOCKED** | 25-table schema + RLS + `20261214000002_rpc_atomic_order_confirm.sql` + `supabaseServerRest` + local atomic JSON durability (`persistence.ts`); remote DB push awaits Supabase URL & service-role keys |
| GitHub Repository & CI Workflow | **WORKING** | Pushed to `https://github.com/Mihir0003/Tarding-Dashboard.git` (`main`) with `.github/workflows/ci.yml` |
| Vercel Production Deployment | **BLOCKED** | TLS root cause solved (`NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem"`); `vercel` CLI token expired (`vercel login` or Vercel Dashboard GitHub import required) |
| Render Backend Deployment | **BLOCKED** | `render.yaml` Blueprint & `backend/` tested (`11/11` Pytest); Render login/account & paid Starter plan approval required |
