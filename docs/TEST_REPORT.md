# Test Report

Verified local runs executed after final code edits:

| Suite | Command | Result | Scope |
|---|---|---|---|
| Shared Types & Strategy Engine Build | `npm run build:packages` | Passed (0 errors) | `packages/shared-types`, `packages/strategy-engine` |
| TypeScript Typecheck | `npm run typecheck` | Passed (0 errors) | All 3 workspaces (`shared-types`, `strategy-engine`, `frontend`) |
| ESLint | `npm run lint` | Passed (0 errors) | `frontend/` |
| Strategy Engine Unit Tests | `npm --workspace=packages/strategy-engine run test` | Passed (16/16) | Indicators, VWAP volume guard, causal pivots, Risk Engine, Hinglish/Hindi stream extractor, Pine source guards, causal backtester |
| Frontend Contract Tests | `npm --workspace=frontend run test` | Passed (2/2) | Order preview/confirm lifecycle, approval hash verification, naked short rejection, TradingView webhook auth guard |
| Python Backend Contract Tests | `PYTHONPATH=backend python3 -m pytest backend/tests -v` | Passed (6/6) | Health, broker contracts, Fernet token encryption, MockBroker idempotency, Hinglish extraction, IST market session windows |
| Next.js Production Build | `npm run build` | Passed (52/52 routes) | All 16 UI pages + `/login` + all API routes |

## Not Yet Executed (Blocked on External Auth / Server Start)

- Playwright E2E browser run (`frontend/e2e/terminal.spec.ts`) — requires running production server & Chromium browser verification.
- Live Groww / Angel One API contract tests — blocked awaiting user broker API credentials & static IP.
- Vercel & Render live deployment verification — blocked awaiting external CLI/account authorization.
