# Security Architecture

- **Single-User Session Auth**: HttpOnly HMAC-SHA256 signed cookie (`li_session`) verified server-side (`frontend/src/lib/server/auth.ts`).
- **Live Execution Kill Switch**: `LIVE_TRADING_ENABLED=false` by default at both frontend and backend, plus runtime `emergencyKillSwitch`.
- **Order Integrity**: 90-second approval expiry + SHA-256 `approvalHash` verification + idempotency key deduplication.
- **Broker Token Encryption**: Backend `cryptography.fernet` AES-based symmetric encryption (`backend/app/core/security.py`); broker tokens are never stored in browser `localStorage` or sent to AI models.
- **TradingView Webhooks**: Authenticated via `TRADINGVIEW_WEBHOOK_SECRET` and deduplicated by `webhookId`; stored as context only and can never directly authorize a live order.
- **Database Isolation**: Supabase Row Level Security (`auth.uid() = user_id`) enabled across all 20 user-scoped tables.
- **HTTP Headers & Rate Limiting**: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, per-IP in-memory rate limiting on API routes, restricted CORS on FastAPI.
