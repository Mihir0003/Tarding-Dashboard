# Database Design (`supabase/migrations/20261214000001_initial_schema.sql`)

- **Timestamps**: All database columns use `timestamptz` (UTC). Market-facing views convert to `Asia/Kolkata`.
- **Tables (25)**:
  `user_profiles`, `user_preferences`, `broker_connections`, `broker_token_refs`, `instruments`, `market_quotes`, `candles`, `strategy_settings`, `strategy_signals`, `signal_confirmations`, `stream_sessions`, `transcript_events`, `extracted_instructions`, `paper_orders`, `paper_positions`, `live_order_refs`, `broker_fills`, `position_snapshots`, `trade_journal`, `risk_settings`, `daily_trading_reports`, `backtest_runs`, `backtest_results`, `audit_logs`, `system_health_events`.
- **Row Level Security**: Enabled on all 20 user-owned tables with `auth.uid() = user_id` policies.
- **Uniqueness & Retention**:
  - `idempotency_key` unique on `paper_orders` and `live_order_refs`.
  - `(symbol, timeframe, candle_time_utc)` unique on `candles`.
  - Retention targets: `market_quotes` (7 days), `transcript_events` (30 days), `system_health_events` (30 days), `candles` (180d intraday / 5y daily), `audit_logs` (365 days).
