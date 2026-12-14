# Risk Management

## Position Sizing Engine (`packages/strategy-engine/src/riskEngine.ts`)

Inputs:
- Total available capital, allocated trading capital, max risk per trade, max daily loss, max trades/day, max open positions, max exposure per index.
- Option entry premium, stop-loss premium, target premium, verified lot size, broker funds.

Rules:
- `permissibleLots = min(affordableLots, riskAdjustedLots)`
- If 1 minimum valid lot exceeds available capital, index exposure, or per-trade risk budget, returns `permissibleLots = 0` and `NO_TRADE`.
- Never increases risk automatically to force a trade.
- `allowNakedOptionSelling` is permanently locked to `false` in TypeScript schemas, API validation, and PostgreSQL `CHECK` constraints.
- Includes estimated brokerage (₹20/order round-trip), statutory taxes/charges, and slippage.
- Explicitly discloses that stop-loss execution is **not guaranteed** during gaps, volatility spikes, or outages.
