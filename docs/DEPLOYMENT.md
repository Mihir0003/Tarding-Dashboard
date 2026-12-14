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

**CLI Status / Blocker**: Running `vercel whoami` in this environment failed with `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` (TLS issuer certificate chain validation error to `vercel.com`), so Vercel production deployment could not be triggered from the local CLI and must be imported directly in the Vercel Dashboard from `Mihir0003/Tarding-Dashboard`.

## 3. Render Persistent Backend Deployment

`render.yaml` defines the Python FastAPI service (`liquidity-intelligence-backend`):
- **Root Directory**: `backend`
- **Build Command**: `pip install -r requirements.txt`
- **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check**: `/api/health`
- **CORS**: Set `ALLOWED_ORIGINS` to the exact Vercel production origin (`https://<your-app>.vercel.app`).

**Hosting Plan & Static IP Notes**:
- Render Free tier sleeps after 15 minutes of inactivity and cannot maintain 09:15–15:30 IST monitoring or position reconciliation.
- Render standard plans do not guarantee a broker-whitelisted dedicated static outbound IP; verify static outbound IP capability before enabling Angel One or Groww live orders (SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013`).
- Do **not** provision paid Render services without explicit approval.

## 4. Supabase Database

- Migration ready at `supabase/migrations/20261214000001_initial_schema.sql` (25 tables, UTC `timestamptz`, RLS enabled on all 20 user-scoped tables).
- Apply via `supabase db push` or Supabase SQL Editor once `NEXT_PUBLIC_SUPABASE_URL` and keys are linked.

## 5. Estimated Monthly Infrastructure Costs

| Tier / Scenario | Components | Est. Monthly Cost |
|---|---|---|
| Demo / Paper Testing | GitHub Private + Vercel Hobby + Supabase Free | **\$0/month** |
| Persistent IST Session Monitoring | + Render Starter always-on Web Service | **~\$7/month** |
| Live API Execution (SEBI Static IP) | + Dedicated static-IP egress / VPS proxy (if required by broker) | **Varies by provider (approval required)** |
