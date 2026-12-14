# Broker Integration

## Unified Broker Interface

Implemented in both TypeScript (`frontend` API routes) and Python (`backend/app/brokers/base.py`):

1. **MockBroker (`mock`)**: Fully operational for Demo Mode and Paper Trading. Strictly isolated from live broker ledgers.
2. **Groww Trading API (`groww`)**:
   - Adapter shell implemented (`GrowwBrokerAdapter`).
   - Requires official `GROWW_API_KEY` and `GROWW_ACCESS_TOKEN` (and active Groww API subscription if required by Groww).
   - Never collects ordinary Groww login passwords via imitation forms.
3. **Angel One SmartAPI (`angel_one`)**:
   - Adapter shell implemented (`AngelOneBrokerAdapter`).
   - Requires `ANGEL_ONE_API_KEY`, `ANGEL_ONE_CLIENT_CODE`, `ANGEL_ONE_MPIN`, `ANGEL_ONE_TOTP_SECRET`, and a whitelisted static outbound IP (`ANGEL_ONE_STATIC_IP`).

## Safety Guarantees

- Active execution broker never switches silently.
- Orders are never duplicated across brokers.
- Real-money execution remains locked unless `LIVE_TRADING_ENABLED=true`, broker is authenticated, risk checks pass, and the user explicitly confirms the exact order hash.
