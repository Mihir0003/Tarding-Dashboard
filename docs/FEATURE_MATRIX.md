# Final Feature Matrix (Audit Verified)

Status legend:
- **WORKING**: Verified end-to-end in code, unit/contract tests, production build, and/or Playwright browser suite.
- **SIMULATED**: Explicitly operating on synthetic/paper data (`isSimulated: true`, `DEMO` badge) isolated from real broker ledgers.
- **PARTIALLY_IMPLEMENTED**: Core engine, schema, or adapter implemented; specific sub-capabilities await external files/feeds.
- **BLOCKED**: Cannot execute live against external service due to missing credentials, source files, TLS/CLI auth, or paid-plan approval.
- **NOT_IMPLEMENTED**: Not built yet.

| Area / Feature | Status | Details & Evidence |
|---|---|---|
| Single-User Auth & CSRF / Rate Limiting | **WORKING** | HMAC-SHA256 HttpOnly cookie (`auth.ts`), strict production secret check, same-origin CSRF check (`http.ts`), `/login` verified in Playwright |
| 16-Page Navigation & Responsive Terminal UI | **WORKING** | All 16 routes + `/login` built (`54/54`), dark/light theme, mobile drawer (`390x844`) verified in Playwright (`4/4`) |
| TradingView Candlestick Charts & Overlays | **WORKING** | `lightweight-charts` `<canvas>`, `1m`–`1w` TFs, fullscreen, toggleable EMAs/VWAP/Pivots/PDH-PDL/ORB/Sweeps/CISD/OB/Breaker/FVG/IFVG |
| Multi-Timeframe Aggregation & Causal Structure | **WORKING** | `aggregateCandles`, causal pivots, sweeps, CISD, OB, Breaker, FVG/IFVG, entry lifecycle (`24/24` strategy unit tests) |
| Combined Technical Strategy & Filters | **WORKING** | Configurable EMA/VWAP/RSI/ADX/PDH-PDL/VIX, unclosed-bar guard, `STALE` guard, conflicting TF/stream resolution |
| Capital & Risk Engine | **WORKING** | Affordability + risk-adjusted lot sizing with exact charge step-down loop, daily loss & index exposure checks, naked short disabled |
| Option-Chain Contract Validation | **WORKING** (w/ **SIMULATED** demo chain) | Validates verified symbol, liquidity, bid-ask spread, affordability; live feed uses Angel One ScripMaster when configured |
| Backtesting Engine | **WORKING** (w/ **SIMULATED** demo data) | Causal replay, conservative SL-before-TP intrabar fills, index-vs-option disclosure |
| Trade Journal, CSV Export & Daily Reports | **WORKING** | Strategy & execution-mode filters, RFC 4180 CSV export, dynamic strategy breakdown in `/api/reports/daily` |
| AI Trading Assistant | **PARTIALLY_IMPLEMENTED** | Tool-grounded deterministic assistant (`POST /api/assistant/chat`) working; LLM natural-language enrichment awaits `AI_PROVIDER_API_KEY` |
| YouTube Player & Bilingual Extractor | **WORKING** | `youtube-nocookie.com` embed, Hindi Devanagari/Hinglish/English extraction, multi-turn context, corrections, negations, dedup |
| Streaming Audio STT & Live Captions | **PARTIALLY_IMPLEMENTED** | `OpenAICompatibleSTTProvider` + `AuthorizedStreamProvider` ready; public YouTube embeds do not expose raw audio/captions without external authorized feed + `AI_PROVIDER_API_KEY` |
| Paper Trading Simulator (`MockBroker`) | **SIMULATED** | Realistic 0.35% slippage, estimated charges, partial/full exit, BE & trailing SL, MockBroker funds/margin reconciliation |
| Live Market Quotes, Candles & Global Intel | **SIMULATED** (Demo default) | `getDemoQuote`, `generateDemoCandles`, `getDemoOptionChain`, `getDemoGlobalIntelligence` (switches to live broker quote when connected) |
| Liquidity Hunter (`liquidity-hunter.pine`) | **BLOCKED** | Original `.pine` file missing from `strategies/pine/`; guarded as `PENDING_PINE_SOURCE` / `NO_TRADE` |
| HTF Sweep CISD (`htf-sweep-cisd.pine`) | **BLOCKED** | Original `.pine` file missing from `strategies/pine/`; guarded as `PENDING_PINE_SOURCE` / `NO_TRADE` |
| Groww Trade API v1 & Angel One SmartAPI | **PARTIALLY_IMPLEMENTED** / **BLOCKED** | Official endpoints, ScripMaster parser, TOTP, timeout `UNKNOWN` + `/api/orders/reconcile`, 10-point SEBI gate contract-tested (`5/5` frontend tests); live calls blocked awaiting server env credentials & static IP |
| Controlled Live Order Execution | **BLOCKED** (Intentionally Locked) | `LIVE_TRADING_ENABLED=false` kill switch active; requires broker auth, SEBI static IP, market session, and explicit approval hash |
| Supabase PostgreSQL Persistence | **PARTIALLY_IMPLEMENTED** / **BLOCKED** | 25-table migration with RLS ready; remote apply blocked awaiting Supabase project URL & keys |
| GitHub Repository & CI Workflow | **WORKING** | Pushed to `https://github.com/Mihir0003/Tarding-Dashboard.git` (`main`) with `.github/workflows/ci.yml` |
| Vercel Production Deployment | **BLOCKED** | `frontend/vercel.json` ready; local `vercel` CLI failed with `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` |
| Render Backend Deployment | **BLOCKED** | `render.yaml` Blueprint & `backend/` tested (`9/9` Pytest); Render CLI/account & paid Starter plan approval required |
| Optional Visual Stream Frame OCR | **NOT_IMPLEMENTED** | Guarded by policy; no authorized creator video-frame source connected |
