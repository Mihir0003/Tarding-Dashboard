# Test & Build Verification Report (V5)

Verified against workspace `/Users/amodwala/Desktop/Trading Dashboard`:

| Check Suite | Command | Result | Coverage Highlights |
|---|---|---|---|
| Shared Packages & TypeScript Check | `npm run build:packages && npm run typecheck` | **PASSED (0 errors)** | `shared-types`, `strategy-engine`, `frontend` (`tsc --noEmit`) |
| ESLint | `npm run lint` | **PASSED (0 errors, 0 warnings)** | Zero warnings across V5 adapters, vault, API routes, and UI |
| Strategy Engine Unit Tests | `npm --workspace=packages/strategy-engine run test` | **PASSED (28/28 across 7 files)** | Indicators, market structure, risk sizing, global instruments, US DST, holidays, multi-asset analysis |
| Frontend Unit & Regression Tests | `npm --workspace=frontend run test` | **PASSED (24/24 across 6 files)** | `brokers.test.ts` (Groww SHA-256 checksum token exchange, CSV master lot parsing, unverified-key guard, 429/401 status, Angel One BUY/SELL + getOrderBook timeout recovery, AES-256-GCM vault masking), `orders.test.ts` (hash check, idempotency, CSRF, naked short guard, live cancel failure guard), `v42Accuracy.test.ts`, `marketDataManager.test.ts`, `globalV4.test.ts`, `phase2.test.ts` |
| Python FastAPI & Worker Tests | `PYTHONPATH=backend python3 -m pytest backend/tests -v` | **PASSED (12/12 across 3 files)** | FastAPI health/brokers/Fernet/Hinglish/session, stream worker restart, `ContinuousMarketMonitor` & `evaluate_global_sessions` |
| Production Next.js Build | `npm run build` | **PASSED (56/56 static + `/api/brokers/test`)** | Zero build errors |
| Playwright End-to-End Suite | `NO_PROXY=127.0.0.1,localhost npm run test:e2e` | **PASSED (7/7 in 5.7s)** | Health checks, 16-route smoke test, live WebSocket tick-to-screen update, **BTCUSD -> ETHUSD sync**, capital/brokers (`/brokers` + Test Connection + Setup Guide), `/terminal` BUY/SELL toggle, mobile overflow checks (`320x568`–`768x1024`) + quick nav, PWA manifest/icons/`/sw.js` API skip/`/offline.html` |
| `npm audit --omit=dev` | `npm audit --omit=dev` | **BLOCKED (Sandbox 403 Policy)** | Offline sandbox blocks outbound `POST registry.npmjs.org/-/npm/v1/security/advisories/bulk` |
| Live Real-Money Broker & Physical Device Tests | Authenticated live account / mobile install | **NOT RUN (Credentials / Device Needed)** | Mocked broker responses used in automated tests; user credentials & static IP needed for read-only live sync |
