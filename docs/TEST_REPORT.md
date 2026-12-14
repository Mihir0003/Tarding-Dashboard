# Test Report

Verified local runs executed after final code edits:

| Suite | Command | Result | Scope |
|---|---|---|---|
| Shared Types & Strategy Engine Build | `npm run build:packages` | Passed (0 errors) | `packages/shared-types`, `packages/strategy-engine` |
| TypeScript Typecheck | `npm run typecheck` | Passed (0 errors) | All 3 workspaces (`shared-types`, `strategy-engine`, `frontend`) |
| ESLint | `npm run lint` | Passed (0 errors) | `frontend/` |
| Strategy Engine Unit Tests | `npm --workspace=packages/strategy-engine run test` | Passed (23/23 across 6 files) | Indicators, MTF aggregation, causal market structure, Risk Engine, Hindi Devanagari/Hinglish/English extraction, multi-turn context, corrections, ambiguity, duplicates, stale/negation rejections, automated stream paper-trading, hybrid cross-check, Pine guards, causal backtester |
| Frontend Contract Tests | `npm --workspace=frontend run test` | Passed (5/5 across 2 files) | Order preview/confirm lifecycle, approval hash verification, naked short rejection, TradingView webhook auth guard, Angel One ScripMaster NIFTY/SENSEX parser, RFC 6238 TOTP & static IP guard, Groww timeout `UNKNOWN` + reconciliation |
| Python Backend Contract Tests | `PYTHONPATH=backend python3 -m pytest backend/tests -v` | Passed (9/9 across 2 files) | Health, broker contracts, Angel One ScripMaster Python parser, Fernet token encryption, MockBroker idempotency, Hinglish/Hindi extraction, IST market session windows, stream worker disconnect/reconnect, restart recovery from disk, stream-end blocking with position reconciliation, YouTube access policy & unconfigured STT guard |
| Next.js Production Build | `npm run build` | Passed (54/54 routes) | All 16 UI pages + `/login` + all API routes |

## Not Yet Executed (Blocked on External Auth / Missing Sources)

- Pine Script parity tests for `liquidity-hunter.pine` and `htf-sweep-cisd.pine` — blocked until original `.pine` files are placed in `strategies/pine/`.
- Playwright E2E browser run (`frontend/e2e/terminal.spec.ts`) — requires running production server & Chromium browser verification.
- Live Groww / Angel One API contract tests — blocked awaiting user broker API credentials & static IP.
- Vercel & Render live deployment verification — blocked awaiting CLI/account authorization and Render plan approval.
