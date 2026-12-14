# API Reference

## Next.js Application API Routes (`frontend/src/app/api/`)

- `GET /api/health` — System readiness, market session, Pine source status, backend reachability
- `GET /api/market/quote` — Index quote (`NIFTY 50`, `SENSEX`, or `BOTH`) + optional global intelligence
- `GET /api/market/candles` — OHLC candles + indicators + chart overlays
- `GET /api/market/instruments` — Verified instrument metadata
- `GET /api/market/option-chain` — Option chain snapshot with Greeks, OI, spread, liquidity
- `POST /api/strategy/analyse` — Run deterministic signal & option-selection evaluation
- `GET /api/strategy/signals` — Signals for one or both indices
- `POST /api/strategy/backtest` — Run causal historical replay backtest
- `GET /api/brokers/status` — Status of Mock, Groww, and Angel One adapters
- `POST /api/brokers/connect` — Switch active broker (enforces real credential checks)
- `POST /api/brokers/disconnect` — Disconnect non-mock broker
- `GET /api/brokers/funds` — Funds for active execution broker
- `GET /api/brokers/positions` — Open positions (isolated Paper vs Live)
- `POST /api/orders/preview` — Validate risk/instrument/session and issue `AWAITING_CONFIRMATION` ticket + approval hash
- `POST /api/orders/confirm` — Verify hash, expiry, idempotency, kill switch, and submit
- `GET /api/orders/status` — List orders by execution mode
- `POST /api/orders/cancel` — Cancel pending order
- `POST /api/orders/modify` — Modify order or position stop-loss / break-even
- `POST /api/stream/start|pause|resume|stop`, `GET /api/stream/status`, `GET|POST /api/stream/events`
- `POST /api/assistant/chat` — Tool-grounded AI assistant endpoint
- `GET|POST /api/paper-trading` — Paper trading ledger and position actions (`PARTIAL_EXIT`, `COMPLETE_EXIT`, `MOVE_SL_BREAKEVEN`, `RESET_DEMO`)
- `GET /api/trades/history` — Filterable trade journal
- `GET /api/reports/daily` — Daily report summary
- `POST /api/webhooks/tradingview` — Secret-authenticated, deduplicated alert ingestion (context only)
- `GET|POST|DELETE /api/auth/session`, `GET|PUT /api/settings`, `POST /api/capital/calculate`

## FastAPI Backend Routes (`backend/app/main.py`)

- `GET /api/health`
- `GET /api/brokers/status`
- `GET /api/session/status`
- `POST /api/stream/extract`
- `WS /ws/market`
