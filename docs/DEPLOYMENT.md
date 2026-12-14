# Deployment Guide

## Frontend (Vercel)

- **Root Directory**: `frontend`
- **Install Command**: `npm install` (at monorepo root, automatically handled by Vercel workspace detection when Root Directory is `frontend` or configured at root)
- **Build Command**: `npm run build`
- **Required Environment Variables**:
  - `NEXT_PUBLIC_DEMO_MODE=true` (initially)
  - `LIVE_TRADING_ENABLED=false`
  - `APP_AUTH_SECRET=<32-byte-random-hex>`
  - `NEXT_PUBLIC_API_BASE_URL=<Render backend URL when deployed>`
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (when Supabase project is linked)

## Persistent Backend (Render)

- Blueprint provided in `render.yaml`.
- **Important Render Plan & IP Notes**:
  - Render Free tier sleeps after 15 minutes of inactivity; do **not** use a sleeping free tier for continuous 09:15–15:30 IST monitoring or position management.
  - Render does not automatically provide broker-compliant dedicated static IP egress on basic plans; verify static IP support before enabling Angel One live execution.
- **Estimated Monthly Recurring Costs (Only if upgrading beyond free Demo Mode)**:
  - GitHub Private Repo: \$0
  - Vercel Hobby (personal non-commercial): \$0
  - Supabase Free tier: \$0 (up to 500 MB DB)
  - Render Starter always-on Web Service (for persistent 6-hour IST monitoring): ~\$7/month
  - Dedicated Static IP / Egress Proxy (if required by Angel One): varies by provider; confirm before provisioning.
