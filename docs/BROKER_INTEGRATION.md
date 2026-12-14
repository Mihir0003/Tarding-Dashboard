# Broker Integration

## Verified Official API Specifications & Regulatory Compliance

1. **SEBI Retail Algorithmic Trading Mandate (`SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013`, mandatory April 1, 2026)**:
   - Mandatory **Static IP whitelisting** mapped to client API keys for automated/API order submission.
   - Mandatory daily OAuth / 2FA (TOTP) session refresh; ordinary password scraping is prohibited.
   - Explicit API order tagging (`order_reference_id` / `uniqueorderid`) and order-rate compliance.
2. **Groww Trading API (`https://api.groww.in`, `X-API-VERSION: 1.0`)**:
   - Auth: `POST /v1/token/api/access` with `Authorization: Bearer <USER_API_KEY>` (daily token expiry ~06:00 IST).
   - Endpoints implemented in `frontend/src/lib/server/brokers/groww.ts`:
     - Funds: `GET /v1/margins/detail/user`
     - Live Quotes: `GET /v1/live-data/quote`
     - Positions: `GET /v1/portfolio/positions`
     - Orders: `POST /v1/order/create`, `POST /v1/order/modify`, `POST /v1/order/cancel`, `GET /v1/order/detail/{groww_order_id}`
   - Note: Groww Trading API access may require an active Groww Trading API subscription plan.
3. **Angel One SmartAPI (`https://apiconnect.angelone.in`)**:
   - Auth: `POST /rest/auth/angelbroking/user/v1/loginByPassword` (Client Code + MPIN + RFC 6238 TOTP + `X-PrivateKey` + static IP headers).
   - Instrument Master: `GET https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json` (parses NIFTY 50 `NFO` and SENSEX `BFO` strikes, expiries, lot sizes, and tokens without hardcoding).
   - Endpoints implemented in `frontend/src/lib/server/brokers/angelOne.ts`:
     - Funds: `GET /rest/secure/angelbroking/user/v1/getRMS`
     - Live Quotes: `POST /rest/secure/angelbroking/market/v1/quote`
     - Orders: `POST /rest/secure/angelbroking/order/v1/placeOrder`, `modifyOrder`, `cancelOrder`, `GET /rest/secure/angelbroking/order/v1/details/{UniqueOrderID}`

## Safety & Isolation Guarantees

- Credentials and tokens are read strictly from server-side environment variables / encrypted token refs (never browser `localStorage` or AI prompts, and never collected via imitation password forms).
- `MockBrokerAdapter` paper records remain strictly isolated from live broker ledgers.
- Network timeouts during order submission transition to `UNKNOWN` and require `POST /api/orders/reconcile` before any retry to prevent duplicate orders.
- Pre-live 10-point compliance gate (`evaluateLiveComplianceChecklist`) blocks real-money execution unless `LIVE_TRADING_ENABLED=true`, broker auth, static IP, market session, funds, risk limits, quote freshness, and explicit approval hash all pass.
