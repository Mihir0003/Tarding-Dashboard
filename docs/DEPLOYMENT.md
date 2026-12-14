# Deployment Guide

## 1. GitHub & CI/CD

- **Repository**: https://github.com/Mihir0003/Tarding-Dashboard.git
- **Default Branch**: `main`
- **CI Workflow**: `.github/workflows/ci.yml` runs `build:packages`, `typecheck`, `lint`, `Vitest`, `Pytest`, and `next build` on every push and PR.
- **Secret Hygiene**: `.gitignore` excludes `.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.key`, `node_modules/`, `.venv/`, build outputs, logs, temporary files, and third-party `strategies/pine/*.pine` files.

## 2. Vercel Frontend Deployment

`frontend/vercel.json` is configured for monorepo builds:
- **Root Directory**: `frontend`
- **Framework**: `nextjs`
- **Install Command**: `cd .. && npm install`
- **Build Command**: `cd .. && npm run build:packages && npm run build`

**Production Environment Variables (Vercel Project Settings):**
- `NEXT_PUBLIC_DEMO_MODE=true`
- `LIVE_TRADING_ENABLED=false`
- `REQUIRE_EXPLICIT_ORDER_CONFIRMATION=true`
- `APP_AUTH_SECRET=<32-byte-random-hex>`
- `NEXT_PUBLIC_API_BASE_URL=<Render backend HTTPS URL once deployed>`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (when Supabase is linked)
- `AI_PROVIDER_API_KEY`, `AI_PROVIDER_BASE_URL`, `AI_MODEL_CHAT`, `YOUTUBE_API_KEY` (optional server-only enhancements)

**CLI Root Cause & Resolution**:
- Root cause of prior `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`: shell environment sets `HTTP_PROXY`/`HTTPS_PROXY=http://127.0.0.1:50140` and `npm` config referenced a missing temporary CA file (`/var/folders/.../exebox-cert-*.crt`).
- Secure resolution verified with `NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem" vercel whoami` (without disabling TLS verification): TLS connected cleanly and reported `Error: The specified token is not valid. Use vercel login to generate a new token.`
- To complete CLI deploy after authenticating: run `NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem" vercel login` and `NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem" vercel --prod`, OR import `Mihir0003/Tarding-Dashboard` (Root Directory: `frontend`) directly in the Vercel Web Dashboard.

## 3. Render Persistent Backend Deployment

`render.yaml` defines the Python FastAPI + `ContinuousMarketMonitor` service (`liquidity-intelligence-backend`):
- **Root Directory**: `backend`
- **Build Command**: `pip install -r requirements.txt`
- **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check**: `/api/health` (`GET /api/monitor/status` & `GET /api/reports/daily` included)
- **CORS**: Set `ALLOWED_ORIGINS` to the exact Vercel production origin (`https://<your-app>.vercel.app`).

**Hosting Plan & Static IP Notes**:
- Render Free tier sleeps after 15 minutes of inactivity and cannot maintain `09:15–15:30 IST` monitoring or position reconciliation.
- Render standard plans do not guarantee a broker-whitelisted dedicated static outbound IP; verify static outbound IP capability before enabling Angel One or Groww live orders (SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013`).
- Do **not** provision paid Render services without explicit approval. A local persistent worker (`npm run backend:dev`) works immediately on localhost.

## 4. Supabase Database

- Schema migrations ready in `supabase/migrations/`:
  - `20261214000001_initial_schema.sql` (25 tables, UTC `timestamptz`, RLS enabled on user-scoped tables)
  - `20261214000002_rpc_atomic_order_confirm.sql` (`pg_advisory_xact_lock` atomic idempotency reservation RPC)
- Apply via `supabase db push` or Supabase SQL Editor once `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured.

## 5. Estimated Monthly Infrastructure Costs

| Tier / Scenario | Components | Est. Monthly Cost |
|---|---|---|
| Demo / Paper Testing | GitHub Private + Vercel Hobby + Supabase Free | **\$0/month** |
| Persistent IST Session Monitoring | + Render Starter always-on Web Service | **~\$7/month** |
| Live API Execution (SEBI Static IP) | + Dedicated static-IP egress / VPS proxy (if required by broker) | **Varies by provider (approval required)** |
