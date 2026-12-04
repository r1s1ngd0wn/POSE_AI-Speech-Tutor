-- POSE AI Speech Tutor: toàn bộ thiết lập database trong MỘT file. Dán vào Supabase > SQL Editor > Run.
-- Gồm các migration cần cho Tutor, theo đúng thứ tự. Bỏ qua 3 migration RAG/tài liệu của InterviewAI cũ (không dùng).

-- ===== 20261024000100_profiles.sql =====
-- Apply after the three Long_RAG baseline migrations.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'user' check (role in ('user', 'admin')),
  target_industry text,
  target_role text,
  experience_level text,
  onboarding_complete boolean generated always as (
    coalesce(length(target_industry) > 0 and length(target_role) > 0 and length(experience_level) > 0, false)
  ) stored,
  created_at timestamptz not null default now(),
  check (length(name) <= 80),
  check (length(target_industry) <= 80),
  check (length(target_role) <= 80),
  check (length(experience_level) <= 80)
);

create function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''), 80))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_auth_user();
insert into public.profiles(id, name)
select id, left(coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', ''), 80) from auth.users
on conflict (id) do nothing;

create function public.is_session_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.sessions s
    where s.id::text = (select auth.jwt()->>'session_id') and s.user_id = (select auth.uid()));
$$;
revoke all on function public.is_session_active() from public, anon;
grant execute on function public.is_session_active() to authenticated;
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update(name, target_industry, target_role, experience_level) on public.profiles to authenticated;
create policy own_profile_read on public.profiles for select to authenticated using (id = (select auth.uid()) and (select public.is_session_active()));
create policy own_profile_update on public.profiles for update to authenticated
using (id = (select auth.uid()) and (select public.is_session_active()))
with check (id = (select auth.uid()) and (select public.is_session_active()));

-- ===== 20261024000200_plans_actions_logs.sql =====
create table public.practice_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title text not null check (length(trim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  unique(id, user_id)
);
create table public.practice_plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  user_id uuid not null default auth.uid(),
  scenario_id text not null check (length(scenario_id) between 1 and 120),
  scheduled_date date not null,
  status text not null default 'scheduled' check (status in ('scheduled','done','skipped')),
  foreign key (plan_id, user_id) references public.practice_plans(id, user_id) on delete cascade
);
create index practice_plans_owner on public.practice_plans(user_id, created_at desc);
create index practice_plan_items_owner on public.practice_plan_items(user_id, plan_id);
create table public.pending_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tool text not null check (tool in ('create_practice_plan','update_practice_plan_item')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  result jsonb
);
create index pending_actions_owner on public.pending_actions(user_id, created_at desc);
create table public.ai_logs (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  request_id uuid, user_id uuid references public.profiles(id) on delete set null,
  capability text not null, prompt_name text, prompt_version text, model text,
  tools text[] not null default '{}', tokens_in bigint, tokens_out bigint,
  latency_ms integer not null check(latency_ms >= 0), cost_usd numeric,
  status text not null check(status in ('ok','error','timeout','invalid_json','refused')),
  error_code text, provider_status integer,
  check(tokens_in is null or tokens_in >= 0), check(tokens_out is null or tokens_out >= 0)
);
create index ai_logs_dashboard on public.ai_logs(created_at desc, capability, model);

alter table public.practice_plans enable row level security;
alter table public.practice_plan_items enable row level security;
alter table public.pending_actions enable row level security;
alter table public.ai_logs enable row level security;
revoke all on public.practice_plans, public.practice_plan_items, public.pending_actions, public.ai_logs from anon, authenticated;
grant select, insert, update, delete on public.practice_plans, public.practice_plan_items to authenticated;
grant select on public.pending_actions to authenticated;
create policy plans_owner on public.practice_plans to authenticated
  using(user_id = (select auth.uid()) and (select public.is_session_active()))
  with check(user_id = (select auth.uid()) and (select public.is_session_active()));
create policy plan_items_owner on public.practice_plan_items to authenticated
  using(user_id = (select auth.uid()) and (select public.is_session_active()))
  with check(user_id = (select auth.uid()) and (select public.is_session_active()));
create policy pending_owner on public.pending_actions for select to authenticated
  using(user_id = (select auth.uid()) and (select public.is_session_active()));
-- Dashboard queries are performed by the privileged backend after requireRole.
-- No client may write logs or mutate the immutable pending-action payload.
grant all on public.profiles, public.practice_plans, public.practice_plan_items, public.pending_actions, public.ai_logs to service_role;

create function public.create_practice_plan(payload jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare plan public.practice_plans; entry jsonb; result jsonb;
begin
  if auth.uid() is null or not public.is_session_active() then raise insufficient_privilege; end if;
  if jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'items must be an array'; end if;
  if jsonb_array_length(payload->'items') not between 1 and 20 then raise exception 'provide 1 to 20 items'; end if;
  insert into public.practice_plans(user_id,title) values(auth.uid(),payload->>'title') returning * into plan;
  for entry in select * from jsonb_array_elements(payload->'items') loop
    insert into public.practice_plan_items(plan_id,user_id,scenario_id,scheduled_date,status)
    values(plan.id,auth.uid(),entry->>'scenarioId',(entry->>'scheduledDate')::date,coalesce(entry->>'status','scheduled'));
  end loop;
  select to_jsonb(plan) || jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(i) order by i.scheduled_date,i.id),'[]'::jsonb))
  into result from public.practice_plan_items i where i.plan_id=plan.id;
  return result;
end;
$$;

create function public.propose_coach_action(tool_name text,payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare action public.pending_actions;
begin
  if auth.uid() is null or not public.is_session_active() then raise insufficient_privilege; end if;
  if tool_name = 'update_practice_plan_item' and not exists(
    select 1 from public.practice_plan_items where id = (payload->>'id')::uuid and user_id=auth.uid()
  ) then raise no_data_found; end if;
  insert into public.pending_actions(user_id,tool,payload) values(auth.uid(),tool_name,payload) returning * into action;
  return to_jsonb(action);
end;
$$;

create function public.confirm_coach_action(action_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare action public.pending_actions; action_result jsonb; item public.practice_plan_items; change jsonb;
begin
  if auth.uid() is null or not public.is_session_active() then raise insufficient_privilege; end if;
  select * into action from public.pending_actions where id=action_id and user_id=auth.uid() for update;
  if not found then raise no_data_found; end if;
  if action.status <> 'pending' then raise exception using errcode='P0003', message='action is no longer pending'; end if;
  if action.expires_at <= clock_timestamp() then raise exception using errcode='P0004', message='action expired'; end if;
  if action.tool = 'create_practice_plan' then
    action_result := public.create_practice_plan(action.payload);
  elsif action.tool = 'update_practice_plan_item' then
    change := action.payload->'change';
    update public.practice_plan_items set
      scenario_id = case when change ? 'scenarioId' then change->>'scenarioId' else scenario_id end,
      scheduled_date = case when change ? 'scheduledDate' then (change->>'scheduledDate')::date else scheduled_date end,
      status = case when change ? 'status' then change->>'status' else status end
    where id=(action.payload->>'id')::uuid and user_id=auth.uid() returning * into item;
    if not found then raise no_data_found; end if;
    action_result := to_jsonb(item);
  else raise exception 'unknown tool'; end if;
  update public.pending_actions set status='confirmed',result=action_result where id=action_id;
  return jsonb_build_object('status','confirmed','result',action_result);
end;
$$;
create function public.cancel_coach_action(action_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare action public.pending_actions;
begin
  if auth.uid() is null or not public.is_session_active() then raise insufficient_privilege; end if;
  select * into action from public.pending_actions where id=action_id and user_id=auth.uid() for update;
  if not found then raise no_data_found; end if;
  if action.status <> 'pending' then raise exception using errcode='P0003', message='action is no longer pending'; end if;
  if action.expires_at <= clock_timestamp() then raise exception using errcode='P0004', message='action expired'; end if;
  update public.pending_actions set status='cancelled' where id=action_id;
  return jsonb_build_object('status','cancelled');
end;
$$;
revoke all on function public.create_practice_plan(jsonb),public.propose_coach_action(text,jsonb),public.confirm_coach_action(uuid),public.cancel_coach_action(uuid) from public,anon;
grant execute on function public.create_practice_plan(jsonb),public.propose_coach_action(text,jsonb),public.confirm_coach_action(uuid),public.cancel_coach_action(uuid) to authenticated;

-- ===== 20261025000100_unified_ai_logs.sql =====
-- One source for RAG, critique and agent usage. Unknown historical usage stays NULL.
alter table public.ai_logs add column if not exists provider text;
alter table public.ai_logs add column if not exists operation text not null default 'unknown';
alter table public.ai_logs add column if not exists legacy_id bigint;
alter table public.ai_logs add column if not exists legacy_user_id text;
create unique index if not exists ai_logs_legacy_id on public.ai_logs(legacy_id);
create index if not exists ai_logs_request on public.ai_logs(request_id) where request_id is not null;
create index if not exists ai_logs_owner_time on public.ai_logs(user_id, created_at desc);
create index if not exists ai_logs_legacy_owner_time on public.ai_logs(legacy_user_id, created_at desc)
  where legacy_user_id is not null;

do $$
begin
  if to_regclass('public.interviewai_ai_request_logs') is not null then
    lock table public.interviewai_ai_request_logs in access exclusive mode;
    insert into public.ai_logs(created_at,user_id,legacy_id,legacy_user_id,provider,model,operation,
      capability,prompt_version,latency_ms,status,error_code)
    select l.created_at,p.id,l.id,l.user_id,l.provider,l.model,l.operation,
      case when l.operation like 'embed%' then 'embed' when l.operation='json' then 'critique' else 'coach' end,
      l.prompt_version,greatest(0,l.duration_ms),
      case when l.status='cancelled' then 'error' else l.status end,
      case when l.status='cancelled' then 'cancelled' else null end
    from public.interviewai_ai_request_logs l
    left join public.profiles p on p.id::text=l.user_id
    on conflict(legacy_id) do nothing;
    -- Retain the source for reconciliation, but application writers must use ai_logs.
    revoke all on public.interviewai_ai_request_logs from anon,authenticated,service_role;
  end if;
end;
$$;

-- An account erasure must not be undone by a later backfill replay.
create or replace function public.erase_legacy_ai_log() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.legacy_id is not null and to_regclass('public.interviewai_ai_request_logs') is not null then
    delete from public.interviewai_ai_request_logs where id=old.legacy_id;
  end if;
  return old;
end;
$$;
revoke all on function public.erase_legacy_ai_log() from public,anon,authenticated;
drop trigger if exists ai_logs_erase_legacy on public.ai_logs;
create trigger ai_logs_erase_legacy after delete on public.ai_logs
for each row execute function public.erase_legacy_ai_log();

-- ===== 20261026000100_admin_ai_usage_summary.sql =====
create or replace function public.admin_ai_usage_summary(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with filtered as (
    select created_at, tokens_in, tokens_out, latency_ms, cost_usd, status
    from public.ai_logs
    where created_at >= p_from and created_at <= p_to
  ),
  totals as (
    select count(*)::bigint as requests,
      coalesce(sum(tokens_in), 0)::bigint as tokens_in,
      coalesce(sum(tokens_out), 0)::bigint as tokens_out,
      avg(latency_ms)::numeric as avg_latency_ms,
      sum(cost_usd)::numeric as known_cost_usd,
      count(cost_usd)::bigint as priced_requests,
      count(*) filter (where cost_usd is null)::bigint as unknown_cost_requests,
      count(*) filter (where status in ('error', 'timeout', 'invalid_json'))::bigint as failed_requests,
      count(*) filter (where status = 'refused')::bigint as refused_requests
    from filtered
  ),
  daily as (
    select date_trunc('day', created_at at time zone 'UTC')::date as day,
      count(*)::bigint as requests,
      sum(cost_usd)::numeric as known_cost_usd,
      count(*) filter (where status in ('error', 'timeout', 'invalid_json'))::bigint as failed_requests,
      count(*) filter (where status = 'refused')::bigint as refused_requests
    from filtered
    group by 1
  ),
  days as (
    select generate_series(
      date_trunc('day', p_from at time zone 'UTC'),
      date_trunc('day', p_to at time zone 'UTC'),
      interval '1 day'
    )::date as day
  )
  select jsonb_build_object(
    'requests', totals.requests,
    'tokensIn', totals.tokens_in,
    'tokensOut', totals.tokens_out,
    'avgLatencyMs', totals.avg_latency_ms,
    'knownCostUsd', totals.known_cost_usd,
    'avgKnownCostUsd', case when totals.priced_requests > 0 then totals.known_cost_usd / totals.priced_requests else null end,
    'pricedRequests', totals.priced_requests,
    'unknownCostRequests', totals.unknown_cost_requests,
    'failedRequests', totals.failed_requests,
    'refusedRequests', totals.refused_requests,
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', days.day,
        'requests', coalesce(daily.requests, 0),
        'knownCostUsd', daily.known_cost_usd,
        'failedRequests', coalesce(daily.failed_requests, 0),
        'refusedRequests', coalesce(daily.refused_requests, 0)
      ) order by days.day)
      from days left join daily using (day)
    ), '[]'::jsonb)
  )
  from totals;
$$;

revoke all on function public.admin_ai_usage_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_ai_usage_summary(timestamptz, timestamptz) to service_role;

-- ===== 20261026000200_enforce_auth_account_status.sql =====
-- Preserve the existing schema and policies while reading current account status
-- from trusted Auth app_metadata. JWT claims may be stale until refresh.
create or replace function public.is_session_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.sessions s
    join auth.users u on u.id = s.user_id
    where s.id::text = (select auth.jwt()->>'session_id')
      and s.user_id = (select auth.uid())
      and coalesce((u.raw_app_meta_data->>'is_active')::boolean, true)
      and (
        u.raw_app_meta_data->>'sessions_valid_after' is null
        or s.created_at > (u.raw_app_meta_data->>'sessions_valid_after')::timestamptz
      )
  );
$$;

-- ===== 20261110000100_tutor_sessions.sql =====
-- AI Speaking Tutor: child profiles and lesson sessions. Same key/value shape as the other app
-- tables; only the trusted backend connects, so row level security is enabled with no policies.
CREATE TABLE IF NOT EXISTS public.tutor_children (id text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS public.tutor_sessions (id text PRIMARY KEY, value jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS tutor_children_parent ON public.tutor_children ((value->>'parentId'));
CREATE INDEX IF NOT EXISTS tutor_sessions_child ON public.tutor_sessions ((value->>'childId'));
ALTER TABLE public.tutor_children ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutor_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutor_children, public.tutor_sessions FROM anon, authenticated;
GRANT ALL ON public.tutor_children, public.tutor_sessions TO service_role;

-- ===== 20261113000100_tutor_progress.sql =====
-- AI Speaking Tutor: one learner-progress document per child (word mastery, level, streak, stickers).
-- Deleted together with the child profile by the backend. Backend-only access, like the other tutor tables.
CREATE TABLE IF NOT EXISTS public.tutor_progress (child_id text PRIMARY KEY, value jsonb NOT NULL);
ALTER TABLE public.tutor_progress ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutor_progress FROM anon, authenticated;
GRANT ALL ON public.tutor_progress TO service_role;

-- ===== 20261113000200_tutor_reports.sql =====
-- AI Speaking Tutor: the latest comprehensive learner report per child. Deleted with the child profile
-- by the backend. Backend-only access, like the other tutor tables.
CREATE TABLE IF NOT EXISTS public.tutor_reports (child_id text PRIMARY KEY, value jsonb NOT NULL);
ALTER TABLE public.tutor_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutor_reports FROM anon, authenticated;
GRANT ALL ON public.tutor_reports TO service_role;

-- ===== 20261124000100_tutor_privacy_review.sql =====
-- AI Speaking Tutor: parent privacy settings (consent, PIN, permissions, daily limit) and teacher judgments.
-- Backend-only access, like the other tutor tables.
CREATE TABLE IF NOT EXISTS public.tutor_parents (parent_id text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS public.tutor_judgments (id text PRIMARY KEY, value jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS tutor_judgments_session ON public.tutor_judgments ((value->>'sessionId'));
ALTER TABLE public.tutor_parents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutor_judgments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutor_parents, public.tutor_judgments FROM anon, authenticated;
GRANT ALL ON public.tutor_parents, public.tutor_judgments TO service_role;

-- Source: 20261204000100_tutor_chats.sql

-- AI Speaking Tutor: stored Free talk conversations, one row per conversation. Holds the turns and the
-- measures computed from them; never audio, and never the wording of a turn the word filter blocked.
-- Deleted with the child profile by the backend. Same key/value shape as the other tutor tables; only
-- the trusted backend connects, so row level security is enabled with no policies.
CREATE TABLE IF NOT EXISTS public.tutor_chats (id text PRIMARY KEY, value jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS tutor_chats_child ON public.tutor_chats ((value->>'childId'));
ALTER TABLE public.tutor_chats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tutor_chats FROM anon, authenticated;
GRANT ALL ON public.tutor_chats TO service_role;

-- A teacher role for the review screens. Roles are assigned by an administrator, for example:
--   UPDATE public.profiles SET role = 'teacher' WHERE id = '<the teacher''s auth user id>';
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('user', 'teacher', 'admin'));
