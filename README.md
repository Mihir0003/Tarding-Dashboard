# Liquidity Intelligence V3

Personal AI-Powered Multi-Broker Indian F&O Trading Platform for **NIFTY 50** and **SENSEX**.

- **GitHub Repository**: https://github.com/Mihir0003/Tarding-Dashboard.git (`main`)
- **Default Mode**: Demo / Paper Trading (`NEXT_PUBLIC_DEMO_MODE=true`, `LIVE_TRADING_ENABLED=false`)

## Monorepo Layout

- `frontend/` — Next.js App Router (16 terminal pages, API routes, TradingView Lightweight Charts, Tailwind CSS, Vitest, Playwright, [vercel.json](frontend/vercel.json))
- `backend/` — Python FastAPI persistent worker & market session service (Pydantic, WebSockets, Fernet token encryption, Pytest)
- `packages/shared-types/` — Shared Zod schemas and TypeScript contracts
- `packages/strategy-engine/` — Deterministic TypeScript indicators, MTF aggregation, market structure, option-chain selector, capital/risk engine, Hindi/English/Hinglish stream extractor, automated stream paper-trader, signal engine, and causal backtester
- `strategies/pine/` — Placeholder location for user-supplied Pine Script files (`*.pine` excluded from Git)
- `supabase/migrations/` — 25-table PostgreSQL schema with UTC timestamps and Row Level Security
- `render.yaml` — Render Blueprint for persistent Python FastAPI backend & stream worker
- `.github/workflows/ci.yml` — GitHub Actions CI pipeline (typecheck, lint, Vitest, Pytest, Next.js build)
- `docs/` — Complete architecture, setup, strategy, broker, YouTube, risk, security, DB, API, deployment, test, status, and limitations documentation

## Quick Local Commands

```bash
npm install
npm run build:packages
npm run typecheck
npm run lint
npm run test
PYTHONPATH=backend python3 -m pytest backend/tests -v
npm run build
NO_PROXY=127.0.0.1,localhost npm run test:e2e
```

Start locally:
```bash
cp .env.example frontend/.env.local
npm run dev          # Frontend on http://localhost:3000
npm run backend:dev  # FastAPI backend on http://localhost:8000
```
