# Deployment Guide (Liquidity Intelligence V4)

## 1. GitHub & CI/CD

- **Repository**: https://github.com/Mihir0003/Tarding-Dashboard.git (`main`)
- **CI Workflow**: `.github/workflows/ci.yml` runs `build:packages`, `typecheck`, `lint`, `Vitest`, `Pytest`, and `next build`.

## 2. Vercel Frontend Deployment (Root Directory: `frontend`)

`frontend/vercel.json` configures the monorepo build automatically. Set these environment variables in Vercel Project Settings:
- **Required Production Safety**:
  - `NEXT_PUBLIC_DEMO_MODE=false`
  - `LIVE_TRADING_ENABLED=false`
  - `REQUIRE_EXPLICIT_ORDER_CONFIRMATION=true`
  - `APP_AUTH_SECRET=<32-byte-random-hex>`
- **Public Crypto Out-of-the-Box**: No key required (`Coinbase Exchange Public API`, `Kraken Public API`, `Binance Public API`).
- **International Markets (US / FX / Commodities / News)**:
  - `TWELVE_DATA_API_KEY`, `TWELVE_DATA_REALTIME=false`, `FINNHUB_API_KEY`
- **Indian F&O Brokers**:
  - Groww: `GROWW_API_KEY`, `GROWW_ACCESS_TOKEN`, `GROWW_STATIC_IP`
  - Angel One: `ANGEL_ONE_API_KEY`, `ANGEL_ONE_CLIENT_CODE`, `ANGEL_ONE_MPIN`, `ANGEL_ONE_TOTP_SECRET`, `ANGEL_ONE_STATIC_IP`
- **Optional Cloud Enhancements**:
  - Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - AI & YouTube: `AI_PROVIDER_API_KEY`, `AI_PROVIDER_BASE_URL`, `AI_MODEL_CHAT`, `YOUTUBE_API_KEY`
  - Persistent Worker: `NEXT_PUBLIC_API_BASE_URL`

**Vercel CLI Note**: `NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem" vercel login` is required locally before running `NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem" vercel --prod`. Pushing to `main` triggers automatic deployment on Vercel if GitHub auto-deploy is active on your existing project.

## 3. Render Persistent Backend & Costs

- `render.yaml` deploys the Python FastAPI service (`backend/` root, health `/api/health`) — **do not provision paid tiers (~$7/month Starter) without approval**. Free tier sleeps after 15 minutes and cannot run continuous IST/global loops; standard Render plans do not provide dedicated broker-whitelisted static IP egress.
