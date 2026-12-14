-- =============================================================================
-- Liquidity Intelligence V3 - Initial Supabase PostgreSQL Schema
-- All timestamps stored in UTC (timestamptz). Market display converts to Asia/Kolkata.
-- Row Level Security (RLS) enforced on all user-scoped tables.
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. User Profile
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. User Preferences
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  default_index text not null default 'NIFTY 50' check (default_index in ('NIFTY 50', 'SENSEX')),
  default_timeframe text not null default '5m',
  default_execution_mode text not null default 'PAPER_TRADING' check (default_execution_mode in ('MONITOR_ONLY', 'PAPER_TRADING', 'CONFIRMED_LIVE')),
  updated_at timestamptz not null default now()
);

-- 3. Broker Connections
create table if not exists public.broker_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  broker_id text not null check (broker_id in ('mock', 'groww', 'angel_one')),
  status text not null,
  is_active_execution boolean not null default false,
  is_active_data_provider boolean not null default false,
  static_ip_configured boolean not null default false,
  session_expires_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, broker_id)
);

-- 4. Secure Broker Token References (stores encrypted ciphertext only, never plaintext)
create table if not exists public.broker_token_refs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  broker_id text not null check (broker_id in ('groww', 'angel_one')),
  encrypted_token text not null,
  key_version text not null default 'v1',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, broker_id)
);

-- 5. Instruments
create table if not exists public.instruments (
  id uuid primary key default gen_random_uuid(),
  exchange text not null check (exchange in ('NSE', 'BSE', 'NFO', 'BFO')),
  trading_symbol text not null,
  instrument_token text not null,
  underlying text not null,
  strike numeric,
  expiry date,
  option_type text not null check (option_type in ('CE', 'PE', 'FUT', 'IDX')),
  lot_size integer not null check (lot_size > 0),
  tick_size numeric not null default 0.05,
  verified boolean not null default false,
  provider text not null,
  updated_at timestamptz not null default now(),
  unique (exchange, trading_symbol)
);

-- 6. Market Quotes (retention target: 7 days)
create table if not exists public.market_quotes (
  id bigserial primary key,
  instrument_id uuid references public.instruments(id) on delete cascade,
  symbol text not null,
  ltp numeric not null,
  volume numeric,
  freshness text not null check (freshness in ('LIVE', 'DELAYED', 'HISTORICAL', 'STALE', 'DEMO')),
  is_simulated boolean not null default false,
  quoted_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_market_quotes_symbol_time on public.market_quotes (symbol, quoted_at desc);

-- 7. Candles (retention target: 180 days intraday, 5 years daily)
create table if not exists public.candles (
  id bigserial primary key,
  symbol text not null,
  timeframe text not null,
  candle_time_utc timestamptz not null,
  open numeric not null,
  high numeric not null,
  low numeric not null,
  close numeric not null,
  volume numeric,
  is_closed boolean not null default true,
  is_simulated boolean not null default false,
  unique (symbol, timeframe, candle_time_utc)
);
create index if not exists idx_candles_lookup on public.candles (symbol, timeframe, candle_time_utc desc);

-- 8. Strategy Settings
create table if not exists public.strategy_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  strategy_mode text not null,
  version integer not null default 1,
  config jsonb not null,
  updated_at timestamptz not null default now(),
  unique (user_id, strategy_mode, version)
);

-- 9. Strategy Signals
create table if not exists public.strategy_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  signal_id text not null unique,
  index_symbol text not null,
  timeframe text not null,
  strategy_source text not null,
  state text not null,
  market_direction text not null,
  htf_bias text not null,
  confluence_score integer not null,
  payload jsonb not null,
  generated_at timestamptz not null default now()
);
create index if not exists idx_strategy_signals_user_time on public.strategy_signals (user_id, generated_at desc);

-- 10. Signal Confirmations
create table if not exists public.signal_confirmations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  signal_id text not null references public.strategy_signals(signal_id) on delete cascade,
  confirmed boolean not null,
  confirmation_notes text,
  confirmed_at timestamptz not null default now()
);

-- 11. Stream Sessions
create table if not exists public.stream_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  youtube_url text,
  provider_type text not null,
  state text not null,
  config jsonb not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

-- 12. Transcript Events (retention target: 30 days)
create table if not exists public.transcript_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.stream_sessions(id) on delete cascade,
  language text not null,
  transcript_text text not null,
  source_provider text not null,
  is_simulated boolean not null default false,
  spoken_at timestamptz not null default now()
);

-- 13. Extracted Instructions
create table if not exists public.extracted_instructions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transcript_event_id uuid references public.transcript_events(id) on delete cascade,
  action text not null,
  validation_status text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

-- 14. Paper Orders (strictly separate from live_order_refs)
create table if not exists public.paper_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null unique,
  trading_symbol text not null,
  side text not null check (side in ('BUY', 'SELL')),
  quantity integer not null check (quantity > 0),
  status text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 15. Paper Positions
create table if not exists public.paper_positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trading_symbol text not null,
  remaining_quantity integer not null check (remaining_quantity >= 0),
  average_entry_price numeric not null,
  realized_pnl_inr numeric not null default 0,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- 16. Live Order References
create table if not exists public.live_order_refs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  broker_id text not null check (broker_id in ('groww', 'angel_one')),
  idempotency_key text not null unique,
  broker_order_id text,
  approval_hash text not null,
  status text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 17. Broker Fills
create table if not exists public.broker_fills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  live_order_id uuid references public.live_order_refs(id) on delete cascade,
  broker_fill_id text not null unique,
  filled_qty integer not null,
  fill_price numeric not null,
  filled_at timestamptz not null
);

-- 18. Position Snapshots
create table if not exists public.position_snapshots (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  execution_mode text not null,
  snapshot jsonb not null,
  captured_at timestamptz not null default now()
);

-- 19. Trade Journal
create table if not exists public.trade_journal (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trade_date_ist date not null,
  execution_mode text not null,
  strategy_source text not null,
  index_symbol text not null,
  contract text not null,
  realized_pnl_inr numeric not null,
  charges_inr numeric not null,
  is_simulated boolean not null default false,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_trade_journal_user_date on public.trade_journal (user_id, trade_date_ist desc);

-- 20. Risk Settings
create table if not exists public.risk_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  total_capital_inr numeric not null,
  allocated_capital_inr numeric not null,
  max_risk_per_trade_inr numeric not null,
  max_daily_loss_inr numeric not null,
  max_trades_per_day integer not null,
  max_open_positions integer not null,
  max_exposure_per_index_inr numeric not null,
  allow_naked_option_selling boolean not null default false check (allow_naked_option_selling = false),
  updated_at timestamptz not null default now()
);

-- 21. Daily Trading Reports
create table if not exists public.daily_trading_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  report_date_ist date not null,
  is_simulated boolean not null default false,
  summary jsonb not null,
  generated_at timestamptz not null default now(),
  unique (user_id, report_date_ist, is_simulated)
);

-- 22. Backtest Runs
create table if not exists public.backtest_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  index_symbol text not null,
  timeframe text not null,
  strategy_mode text not null,
  status text not null,
  config jsonb not null,
  created_at timestamptz not null default now()
);

-- 23. Backtest Results
create table if not exists public.backtest_results (
  run_id uuid primary key references public.backtest_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  metrics jsonb not null,
  equity_curve jsonb not null,
  trades jsonb not null,
  completed_at timestamptz not null default now()
);

-- 24. Audit Logs (retention target: 365 days)
create table if not exists public.audit_logs (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  category text not null,
  message text not null,
  metadata jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_time on public.audit_logs (created_at desc);

-- 25. System Health Events (retention target: 30 days)
create table if not exists public.system_health_events (
  id bigserial primary key,
  component text not null,
  status text not null,
  details jsonb,
  recorded_at timestamptz not null default now()
);

-- =============================================================================
-- Row Level Security Policies
-- =============================================================================

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'user_profiles', 'user_preferences', 'broker_connections', 'broker_token_refs',
    'strategy_settings', 'strategy_signals', 'signal_confirmations', 'stream_sessions',
    'transcript_events', 'extracted_instructions', 'paper_orders', 'paper_positions',
    'live_order_refs', 'broker_fills', 'position_snapshots', 'trade_journal',
    'risk_settings', 'daily_trading_reports', 'backtest_runs', 'backtest_results'
  ]
  loop
    execute format('alter table public.%I enable row level security;', tbl);
  end loop;
end $$;

create policy "Users manage own profile" on public.user_profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users manage own preferences" on public.user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own broker connections" on public.broker_connections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own broker tokens" on public.broker_token_refs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own strategy settings" on public.strategy_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own strategy signals" on public.strategy_signals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own signal confirmations" on public.signal_confirmations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own stream sessions" on public.stream_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own transcript events" on public.transcript_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own extracted instructions" on public.extracted_instructions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own paper orders" on public.paper_orders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own paper positions" on public.paper_positions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own live order refs" on public.live_order_refs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own broker fills" on public.broker_fills
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own position snapshots" on public.position_snapshots
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own trade journal" on public.trade_journal
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own risk settings" on public.risk_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own daily reports" on public.daily_trading_reports
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own backtest runs" on public.backtest_runs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own backtest results" on public.backtest_results
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
