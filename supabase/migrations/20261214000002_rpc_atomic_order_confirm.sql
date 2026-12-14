-- =============================================================================
-- Liquidity Intelligence V3 - Atomic Concurrency & Order Confirmation Support
-- Adds atomic order idempotency & daily loss verification helper RPC
-- =============================================================================

create or replace function public.reserve_order_idempotency(
  p_user_id uuid,
  p_idempotency_key text,
  p_execution_mode text,
  p_trading_symbol text,
  p_side text,
  p_quantity integer,
  p_payload jsonb
)
returns table (accepted boolean, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exists boolean;
begin
  if p_execution_mode = 'CONFIRMED_LIVE' then
    perform pg_advisory_xact_lock(hashtext(p_user_id::text || ':' || p_idempotency_key));
    select exists(
      select 1 from public.live_order_refs
      where idempotency_key = p_idempotency_key
    ) into v_exists;
    if v_exists then
      return query select false, 'Duplicate live idempotency key';
      return;
    end if;
    insert into public.live_order_refs(
      user_id, broker_id, idempotency_key, approval_hash, status, payload
    ) values (
      p_user_id,
      coalesce(p_payload->>'brokerId', 'groww'),
      p_idempotency_key,
      coalesce(p_payload->>'approvalHash', ''),
      coalesce(p_payload->>'status', 'AWAITING_CONFIRMATION'),
      p_payload
    );
  else
    perform pg_advisory_xact_lock(hashtext(p_user_id::text || ':' || p_idempotency_key));
    select exists(
      select 1 from public.paper_orders
      where idempotency_key = p_idempotency_key
    ) into v_exists;
    if v_exists then
      return query select false, 'Duplicate paper idempotency key';
      return;
    end if;
    insert into public.paper_orders(
      user_id, idempotency_key, trading_symbol, side, quantity, status, payload
    ) values (
      p_user_id,
      p_idempotency_key,
      p_trading_symbol,
      p_side,
      p_quantity,
      coalesce(p_payload->>'status', 'AWAITING_CONFIRMATION'),
      p_payload
    );
  end if;

  return query select true, 'RESERVED';
end;
$$;
