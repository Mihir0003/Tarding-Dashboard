# Project Status — Liquidity Intelligence V4

**Upgrade**: Liquidity Intelligence V4 – Global AI Trading Terminal
**Repository**: `https://github.com/Mihir0003/Tarding-Dashboard.git` (`main`)
**Production Defaults**: `NEXT_PUBLIC_DEMO_MODE=false`, `LIVE_TRADING_ENABLED=false`

| Component | Status | Notes |
|---|---|---|
| Core Production Purity & `DATA_UNAVAILABLE` Guards | **WORKING** | Removed default synthetic feed & ₹1,00,000 MockBroker balance from production startup |
| Cryptocurrency Public Feeds (Coinbase / Kraken / Binance) | **WORKING** | Live 24/7 BTC/ETH/SOL/XRP feeds without paid keys |
| Global Instruments, Auto-Switch & DST Exchange Calendars | **WORKING** | India, USA (EDT/EST DST + 2026 holidays), FX (24/5), Commodities (Spot vs MCX), Crypto (24/7), Global Indices |
| Advanced Charts, Watchlist & Persistent Drawings | **WORKING** | Candles/Bars/Line/Area, SMA/Bollinger/Supertrend/EMA/VWAP/Volume, RSI/MACD readout, persisted price lines |
| Global US / FX / Commodities / India Broker Feeds | **AUTHENTICATION_REQUIRED** / **DATA_PROVIDER_REQUIRED** | Official adapters implemented; awaiting server API keys (`TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, Groww, Angel One) |
| Original Pine Script Strategy Parity | **BLOCKED** | Awaiting `strategies/pine/liquidity-hunter.pine` & `htf-sweep-cisd.pine` |
| Persistent FastAPI Global Monitor | **WORKING** (Local) / **BLOCKED** (Render) | `evaluate_global_sessions` + `ContinuousMarketMonitor` verified (`12/12` Pytest); Render deploy awaits approval |
| Verification Suite & GitHub CI | **WORKING** | `28/28` strategy Vitest, `14/14` frontend Vitest, `12/12` Pytest, `62/62` Next.js build, `4/4` Playwright E2E |
