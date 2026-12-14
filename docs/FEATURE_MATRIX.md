# Final Feature Matrix — Liquidity Intelligence V5

Status legend:
- **WORKING**: Verified end-to-end with genuine streaming/REST data, automated tests, production build, and browser/Playwright verification.
- **PARTIALLY_IMPLEMENTED**: Core engine, schema, UI, or adapter implemented; awaiting optional keys/services or physical-device installation test.
- **AUTHENTICATION_REQUIRED**: Official API implemented; awaiting user credentials / session token / login.
- **DATA_PROVIDER_REQUIRED**: Asset class & instrument metadata mapped; awaiting external market-data API key (e.g., Twelve Data / Finnhub).
- **BLOCKED**: Awaiting missing third-party Pine source files, CLI auth, or paid-service approval.

| Area / Feature | Status | Details & Evidence |
|---|---|---|
| Live Public Crypto WebSocket Streaming (`BTCUSD`, `ETHUSD`, `SOLUSD`, `XRPUSD`) | **WORKING** | Multiplexed `Coinbase Exchange WebSocket` (`ticker` + `heartbeat` channels; 122s continuous soak w/ 0 disconnects & 2,169 BTC-USD ticks) + `STRICT_EXCHANGE` isolation vs `AUTO_FALLBACK` atomic sync across exchange metadata, candles, strategy & TradingView links |
| Canonical Instrument Synchronization & Switch Reset | **WORKING** | Synchronous `canonicalInstrument` resolution, `AbortController` + generation counter, missing-ref `N/A` handling, spot Gold (`CMD:XAUUSD`) vs INR `MCX:GOLD` separation (`v42Accuracy.test.ts`, `terminal.spec.ts`) |
| Incremental Lightweight Charts + Touch Gestures | **WORKING** | Persistent chart canvas using `mainSeries.update()` + `volSeries.update()`, pinch zoom + horizontal touch scroll, `Next Bar` live countdown |
| Installable Mobile PWA (`manifest.webmanifest`, Icons, Safe SW, Quick Nav) | **WORKING** (Playwright Mobile Verified; Physical Device Pending) | Manifest, PNG/SVG/maskable/Apple icons, `/offline.html`, network-only-financial `sw.js`, Android/iPhone install UX, bottom quick-nav (`320x568`–`768x1024` zero overflow) |
| Groww & Angel One Official Adapters + AES-256-GCM Server Vault | **AUTHENTICATION_REQUIRED** (Verified w/ Official Contract & Mocked Broker Tests) | Verified session gating (`CONNECTED_READ_ONLY` / `CONNECTED_TRADING` only after API check passes), Groww SHA-256 checksum token exchange + CSV master (`groww.ts`), Angel One TOTP `loginByPassword` + ScripMaster (`angelOne.ts`), encrypted vault (`credentialVault.ts`), `POST /api/brokers/test`, `/brokers` Connect/Reconnect/Test/Disconnect/Setup Guide UI |
| BUY / SELL Order Execution, Live Exit Safety & Order Lifecycle | **WORKING** (Mocked Live + Paper Verified; `LIVE_TRADING_ENABLED=false`) | Server-side `/api/orders/preview`, `/confirm`, `/cancel`, `/modify`, `/reconcile`, `/status`; live `SELL` checks unencumbered long qty & pending exit orders; real `cancel`/`modify` forward to broker API; 10-point live compliance gate |
| US Equities, Forex, Spot Commodities, Global Indices | **DATA_PROVIDER_REQUIRED** | Official `TwelveDataProvider` & `FinnhubProvider` ready; activates on `TWELVE_DATA_API_KEY` / `FINNHUB_API_KEY` |
| Original Pine Script Strategy Parity | **BLOCKED** | Awaiting `strategies/pine/liquidity-hunter.pine` & `htf-sweep-cisd.pine` (`PENDING_PINE_SOURCE`) |
| Vercel Production Deploy & Static-IP Render Worker | **BLOCKED** (Auth / Paid Plan / Static IP) | `main` push triggers GitHub-linked Vercel project; CLI deploy awaits valid local `vercel login` token; live static-IP execution gateway requires paid static egress hosting approval |
