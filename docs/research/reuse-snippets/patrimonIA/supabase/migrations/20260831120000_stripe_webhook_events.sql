-- Issue #241 (Epic #235) — durable, replay-safe ledger of Stripe webhook
-- events. Builds on the signed raw-body webhook from issue #93; the webhook
-- still verifies `stripe-signature` exactly as before. This table makes
-- duplicate delivery, retries and support diagnosis explicit at the EVENT
-- level, instead of depending forever on every downstream mutation being
-- perfectly idempotent.
--
-- Only service_role touches this table: the webhook runs with no Supabase
-- session (Stripe signs the request), exactly like issue #93's writes to
-- `profiles`. RLS is enabled with ZERO policies for authenticated/anon
-- (default-deny) and no GRANT to them — same boundary shape as
-- marketplace_connection_tokens (migration 20260814120000).

create table public.stripe_webhook_events (
  event_id text primary key,                    -- Stripe's evt_... id
  type text not null,                           -- e.g. checkout.session.completed
  stripe_created_at timestamptz,                -- event.created, Stripe's clock
  received_at timestamptz not null default now(),
  status text not null default 'received'
    check (status in ('received', 'processing', 'processed', 'failed')),
  attempts integer not null default 0,
  processed_at timestamptz,
  -- Safe class/text only — NEVER a payload, card data or PII.
  last_error text,
  related_customer_id text,
  related_subscription_id text,
  updated_at timestamptz not null default now()
);

-- Only the not-yet-done rows are ever scanned (support diagnosis / a future
-- sweeper); a partial index keeps it tiny.
create index stripe_webhook_events_pending_idx
  on public.stripe_webhook_events (received_at)
  where status in ('received', 'processing', 'failed');

create trigger stripe_webhook_events_set_updated_at
  before update on public.stripe_webhook_events
  for each row execute function public.set_updated_at();

alter table public.stripe_webhook_events enable row level security;
-- No policies for authenticated/anon: only service_role (bypasses RLS)
-- ever reads or writes this table. The empty policy list is the boundary,
-- not an oversight.

-- L-002 (docs/lessons-learned.md): explicit GRANT in the same migration
-- that creates the table. authenticated/anon get nothing, ever.
grant select, insert, update, delete on public.stripe_webhook_events to service_role;

-- ---------------------------------------------------------------------
-- Atomic claim: register the event if new, then claim it for processing
-- in a single statement so two concurrent deliveries of the same event
-- cannot both run the business logic.
--
-- Returns:
--   'procesar'      -> caller claimed it; run the business logic, then
--                      mark processed/failed.
--   'ya_procesado'  -> already fully processed; return 2xx, do NOT re-run.
--   'en_curso'      -> another delivery is processing it right now; return
--                      non-2xx so Stripe retries later.
--
-- A row stuck in 'processing' for >15 min (a crashed process) is
-- reclaimable — Stripe retries failed deliveries for up to 3 days.
-- ---------------------------------------------------------------------
create or replace function public.reclamar_evento_stripe(
  p_event_id text,
  p_type text,
  p_stripe_created_at timestamptz,
  p_customer_id text,
  p_subscription_id text
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  insert into public.stripe_webhook_events
    (event_id, type, stripe_created_at, related_customer_id, related_subscription_id)
  values
    (p_event_id, p_type, p_stripe_created_at, p_customer_id, p_subscription_id)
  on conflict (event_id) do nothing;

  update public.stripe_webhook_events
     set status = 'processing',
         attempts = attempts + 1
   where event_id = p_event_id
     and (status in ('received', 'failed')
          or (status = 'processing' and updated_at < now() - interval '15 minutes'));

  if found then
    return 'procesar';
  end if;

  select status into v_status
    from public.stripe_webhook_events
   where event_id = p_event_id;

  if v_status = 'processed' then
    return 'ya_procesado';
  end if;
  return 'en_curso';
end;
$$;

revoke all on function public.reclamar_evento_stripe(text, text, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.reclamar_evento_stripe(text, text, timestamptz, text, text)
  to service_role;
