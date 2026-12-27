-- =====================================================================
-- NimoSail: USAGE STATS (nightly totals + limit warnings, 27.12.2026)
-- =====================================================================
-- Run once on Frankfurt on 27.12.2026. Also in 00-full-database-setup.sql
-- (section 5d).
--
-- What it adds (all in the "private" schema, which the app can't read):
--   * usage_snapshots: one row of totals a night. Totals only: no names,
--     no emails, no sails, no places.
--   * usage_alerts: which limit warnings have already been emailed, so each
--     one is sent once and not every night.
--   * a nightly job, usage-snapshot, at 01:00 UTC (03:00 Israel in winter,
--     04:00 in summer).
--
-- THE JOB STARTS SWITCHED OFF. Switch it on once the privacy policy that
-- mentions counting totals is live (planned for 1 January 2027):
--   select cron.alter_job((select jobid from cron.job where jobname = 'usage-snapshot'), active := true);
--
-- Who is counted: everyone except our own test accounts, which are
-- sailapp141@gmail.com and its + addresses (demo, Play review). Pete's own
-- account, petejackson141, is a real one and is counted. The free limits
-- count every account, because Supabase does too.
--
-- Useful checks:
--   everything the stats page shows:   select private.usage_report();
--   send a test warning email now:     select private.check_usage_limits(true);
--
-- To put the nightly totals back from a backup, paste what's inside
-- tables/usage_snapshots.json between the two $data$ marks:
--   insert into private.usage_snapshots
--   select * from jsonb_populate_recordset(null::private.usage_snapshots, $data$[...]$data$::jsonb)
--   on conflict (day) do nothing;
-- =====================================================================

-- 1. the two tables
create table if not exists private.usage_snapshots (
  day              date primary key,          -- Israel date the count was taken
  taken_at         timestamptz not null default now(),
  users            integer not null,          -- real accounts
  active_7         integer not null,          -- opened the app in the last 7 days
  active_30        integer not null,
  users_with_sail  integer not null,          -- have ever logged a sail
  new_30           integer not null,          -- joined in the last 30 days
  new_30_with_sail integer not null,          -- ...and have logged a sail
  sails            integer not null,          -- not counting deleted ones
  photos           integer not null,
  all_active_30    integer not null,          -- test accounts included, for the limit
  db_bytes         bigint  not null,
  photo_bytes      bigint  not null
);
create table if not exists private.usage_alerts (
  metric  text primary key,
  level   integer not null,                   -- 0 = fine, 70 = amber, 90 = red
  sent_at timestamptz
);
-- Locked twice: no access for the app, and row security with no rules.
alter table private.usage_snapshots enable row level security;
alter table private.usage_alerts    enable row level security;
revoke all on private.usage_snapshots, private.usage_alerts from public, anon, authenticated;

-- 2. count everything as it is right now (saves nothing)
create or replace function private.usage_totals()
returns private.usage_snapshots language sql stable set search_path = ''
as $$
  with accounts as (
    select u.id, u.created_at,
           coalesce(u.email, '') ~* '^sailapp141[+@]' as is_test,
           -- People stay signed in for months, so the last sign-in alone
           -- counts too few. A session is refreshed whenever the app is used.
           greatest(u.last_sign_in_at,
                    (select max(coalesce(s.refreshed_at at time zone 'utc', s.created_at))
                       from auth.sessions s where s.user_id = u.id)) as last_seen,
           exists (select 1 from public.trips t where t.user_id = u.id) as has_sail
      from auth.users u
  ),
  real_people as (select * from accounts where not is_test),
  files as (
    select (storage.foldername(o.name))[1] as owner,
           coalesce((o.metadata->>'size')::bigint, 0) as bytes
      from storage.objects o where o.bucket_id = 'trip-photos'
  )
  select
    (now() at time zone 'Asia/Jerusalem')::date,
    now(),
    (select count(*) from real_people)::int,
    (select count(*) from real_people where last_seen > now() - interval '7 days')::int,
    (select count(*) from real_people where last_seen > now() - interval '30 days')::int,
    (select count(*) from real_people where has_sail)::int,
    (select count(*) from real_people where created_at > now() - interval '30 days')::int,
    (select count(*) from real_people where created_at > now() - interval '30 days' and has_sail)::int,
    (select count(*) from public.trips t join real_people r on r.id = t.user_id where t.deleted_at is null)::int,
    (select count(*) from files f join real_people r on r.id::text = f.owner)::int,
    (select count(*) from accounts where last_seen > now() - interval '30 days')::int,
    pg_catalog.pg_database_size(pg_catalog.current_database()),
    (select coalesce(sum(bytes), 0) from files)::bigint;
$$;

-- 3. the free limits (Supabase free plan, checked 22.12.2026).
--    If the plan or its limits change, change the numbers here only.
create or replace function private.usage_limits(s private.usage_snapshots)
returns table (metric text, label text, used bigint, allowed bigint, unit text)
language sql immutable set search_path = ''
as $$
  values
    ('photos',   'Photo storage',           s.photo_bytes,           1000000000::bigint, 'bytes'),
    ('database', 'Database',                s.db_bytes,               500000000::bigint, 'bytes'),
    ('active',   'Active users in 30 days', s.all_active_30::bigint,      50000::bigint, 'people');
$$;

-- 4. email a warning when a limit first passes 70% (amber) or 90% (red)
create or replace function private.check_usage_limits(is_test boolean default false)
returns void language plpgsql set search_path = ''
as $$
declare
  s     private.usage_snapshots := private.usage_totals();
  r     record;
  pct   numeric;
  old   integer;
  lvl   integer;
  items jsonb := '[]'::jsonb;
begin
  for r in select * from private.usage_limits(s) loop
    pct := round(100.0 * r.used / r.allowed, 1);
    lvl := case when pct >= 90 then 90 when pct >= 70 then 70 else 0 end;
    select a.level into old from private.usage_alerts a where a.metric = r.metric;
    old := coalesce(old, 0);
    if is_test or lvl > old then
      items := items || jsonb_build_object('label', r.label, 'pct', pct, 'level', lvl,
                                           'used', r.used, 'allowed', r.allowed, 'unit', r.unit);
    end if;
    -- A test changes nothing. Going back down needs 5% to spare, so a number
    -- hovering around the line doesn't send an email every few days.
    if not is_test and (lvl > old or (lvl < old and pct < old - 5)) then
      insert into private.usage_alerts (metric, level, sent_at)
      values (r.metric, lvl, case when lvl > old then now() end)
      on conflict (metric) do update
        set level = excluded.level, sent_at = coalesce(excluded.sent_at, private.usage_alerts.sent_at);
    end if;
  end loop;
  if jsonb_array_length(items) > 0 then
    perform private.call_notify(jsonb_build_object('type', 'usage-limit', 'test', is_test, 'items', items));
  end if;
end;
$$;

-- 5. the nightly job: save the row, then check the limits
create or replace function private.take_usage_snapshot()
returns void language plpgsql set search_path = ''
as $$
begin
  delete from private.usage_snapshots where day = (now() at time zone 'Asia/Jerusalem')::date;
  insert into private.usage_snapshots select (private.usage_totals()).*;
  begin
    perform private.check_usage_limits();
  exception when others then
    raise warning 'usage limits not checked: %', sqlerrm;  -- the row still gets saved
  end;
end;
$$;

-- 6. everything the stats page shows, in one answer
create or replace function private.usage_report()
returns jsonb language sql stable set search_path = ''
as $$
  with s as (select private.usage_totals() as t)
  select jsonb_build_object(
    'now',      (select to_jsonb(s.t) from s),
    'limits',   (select jsonb_agg(to_jsonb(l)) from s, private.usage_limits(s.t) l),
    'months',   (select coalesce(jsonb_agg(m order by m.month), '[]'::jsonb) from (
                   select to_char(u.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM') as month,
                          count(*) as joined,
                          count(*) filter (where exists (select 1 from public.trips t where t.user_id = u.id)) as with_sail
                     from auth.users u
                    where coalesce(u.email, '') !~* '^sailapp141[+@]'
                    group by 1) m),
    'history',  (select coalesce(jsonb_agg(to_jsonb(h) order by h.day), '[]'::jsonb) from private.usage_snapshots h),
    'counting', (select coalesce(bool_or(j.active), false) from cron.job j where j.jobname = 'usage-snapshot'));
$$;

revoke all on function private.usage_totals()                         from public, anon, authenticated;
revoke all on function private.usage_limits(private.usage_snapshots)  from public, anon, authenticated;
revoke all on function private.check_usage_limits(boolean)            from public, anon, authenticated;
revoke all on function private.take_usage_snapshot()                  from public, anon, authenticated;
revoke all on function private.usage_report()                         from public, anon, authenticated;

-- 7. the timer, made switched off (running this file again leaves it as it is)
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'usage-snapshot') then
    perform cron.alter_job(
      cron.schedule('usage-snapshot', '0 1 * * *', 'select private.take_usage_snapshot()'),
      active := false);
  end if;
end $$;

-- 8. for the weekly backup: the saved nightly totals as one JSON list.
--    The backup program can't reach the private schema, so this hands them
--    over. Only the secret key may call it, never the app.
create or replace function public.usage_history_for_backup()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(h) order by h.day), '[]'::jsonb)
    from private.usage_snapshots h;
$$;
revoke all on function public.usage_history_for_backup() from public, anon, authenticated;
grant execute on function public.usage_history_for_backup() to service_role;
