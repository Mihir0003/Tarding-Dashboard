# Liquidity Intelligence V3

Personal AI-Powered Multi-Broker Indian F&O Trading Platform for **NIFTY 50** and **SENSEX**.

> **Safety & Status Notice:**
> - **Demo Mode is enabled by default** (`NEXT_PUBLIC_DEMO_MODE=true`) and **live real-money execution is locked** (`LIVE_TRADING_ENABLED=false`).
> - Original third-party Pine Script source files (`strategies/pine/liquidity-hunter.pine` and `strategies/pine/htf-sweep-cisd.pine`) are **not included** yet; those strategy modes are explicitly guarded and return `PENDING_PINE_SOURCE` / `NO_TRADE` until provided.
> - Real-money broker integrations (Groww Trading API, Angel One SmartAPI) require official credentials, static IP verification (for Angel One), and regulatory compliance verification before enabling.

## Monorepo Layout

- `frontend/` — Next.js App Router (16 terminal pages, API routes, TradingView Lightweight Charts, Tailwind CSS, Vitest, Playwright)
- `backend/` — Python FastAPI persistent worker & market session service (Pydantic, WebSockets, Fernet token encryption, Pytest)
- `packages/shared-types/` — Shared Zod schemas and TypeScript contracts
- `packages/strategy-engine/` — Deterministic TypeScript indicators, option-chain selector, capital/risk engine, Hindi/English/Hinglish stream extractor, signal engine, and causal backtester
- `strategies/pine/` — Placeholder location for user-supplied Pine Script files
- `supabase/migrations/` — PostgreSQL schema with UTC timestamps and Row Level Security
- `docs/` — Architecture, setup, strategy, broker, YouTube, risk, security, DB, API, deployment, test, status, and limitations documentation

## Quick Local Commands

```bash
# Install workspace dependencies
npm install

# Build shared packages & run typecheck, lint, and TypeScript tests
npm run build:packages
npm run typecheck
npm run lint
npm run test

# Run Python backend tests
PYTHONPATH=backend python3 -m pytest backend/tests -v

# Start Next.js frontend (http://localhost:3000)
npm run dev

# Start FastAPI backend (http://localhost:8000)
npm run backend:dev
```
