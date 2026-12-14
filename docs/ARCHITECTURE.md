# Architecture

## High-Level Topology

```
[Next.js App Router (frontend/)]
  ├── 16 Terminal UI Pages (App Router, Tailwind CSS, Lightweight Charts)
  ├── Next.js Server API Routes (/api/*) — Auth, Validation, Rate Limiting, Demo/Paper Store
  └── Consumes @liquidity-intelligence/strategy-engine & @liquidity-intelligence/shared-types

[Python FastAPI Service (backend/)]
  ├── Persistent Market Session Manager (09:00–15:30 IST, Holiday Calendar)
  ├── Broker Adapter Contracts (MockBroker, GrowwBroker, AngelOneBroker)
  ├── Stream Extraction Worker & WebSocket Heartbeat (/ws/market)
  └── Fernet AES Token Encryption

[Supabase PostgreSQL (supabase/migrations/)]
  └── 25 UTC-timestamped tables with Row Level Security (RLS)
```

## Service Boundaries

1. **Deterministic Strategy Engine (`packages/strategy-engine`)**: Single source of truth for indicators, causal pivot/FVG detection, option-chain filtering, capital/risk sizing, backtesting, and stream instruction validation.
2. **Next.js Frontend & BFF (`frontend/`)**: Renders UI, signs HttpOnly single-user session cookies, enforces server-side order safety checks, and separates `paperOrders`/`paperPositions` from `liveOrders`/`livePositions`.
3. **FastAPI Worker (`backend/`)**: Handles persistent long-running processes that should not execute inside serverless Vercel functions (6-hour market session monitoring, WebSocket heartbeats, broker reconciliation).
