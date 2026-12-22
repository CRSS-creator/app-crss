-- The old frontend must remain usable while the new build is being published.
-- The first authenticated check by the upgraded server activates enforcement.
create table if not exists crss_access.mfa_rollout (
  singleton boolean primary key default true check(singleton),
  started_at timestamptz not null default now()
);
create table if not exists crss_access.daily_devices (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  factor_id uuid not null references auth.mfa_factors(id) on delete cascade,
  revision text not null,
  valid_until timestamptz not null
);
create table if not exists crss_access.daily_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  digest text not null references crss_access.daily_devices(digest) on delete cascade
);
alter table crss_access.mfa_rollout enable row level security;
alter table crss_access.daily_devices enable row level security;
alter table crss_access.daily_sessions enable row level security;
revoke all on crss_access.mfa_rollout,crss_access.daily_devices,crss_access.daily_sessions from public,anon,authenticated;

create or replace function crss_access.allowed(p_user uuid, p_session uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from crss_access.daily_sessions g
    join crss_access.daily_devices d on d.digest=g.digest
    join auth.users u on u.id=d.user_id
    join auth.sessions s on s.id=g.session_id and s.user_id=u.id
    join auth.mfa_factors f on f.id=d.factor_id and f.user_id=u.id
    join public.profiles p on p.id=u.id
    where u.id=p_user and s.id=p_session and p.aktywne is true
      and (u.banned_until is null or u.banned_until<=now())
      and (s.not_after is null or s.not_after>now())
      and f.factor_type='totp' and f.status='verified'
      and d.revision=u.raw_app_meta_data->>'crss_password_v3'
      and d.valid_until>now()
  )
$$;
revoke all on function crss_access.allowed(uuid,uuid) from public,anon,authenticated;

create or replace function public.crss_login_step(
  p_user uuid, p_session uuid, p_device text, p_confirm boolean
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_revision text;
  login_time timestamptz;
  verified_factor uuid;
  local_day date := (now() at time zone 'Europe/Warsaw')::date;
  deadline timestamptz := (local_day + 1)::timestamp at time zone 'Europe/Warsaw';
begin
  select u.raw_app_meta_data->>'crss_password_v3', s.created_at into v_revision,login_time
    from auth.users u join auth.sessions s on s.user_id=u.id
    join public.profiles p on p.id=u.id
    where u.id=p_user and p.aktywne is true and s.id=p_session
      and (s.not_after is null or s.not_after>now())
      and (u.banned_until is null or u.banned_until<=now());
  if not found then return 'blocked'; end if;

  if not exists(select 1 from crss_access.mfa_rollout) then
    insert into crss_access.mfa_rollout(singleton) values(true) on conflict do nothing;
  end if;

  if not p_confirm and crss_access.allowed(p_user,p_session) then return 'ok'; end if;

  if v_revision is null then
    if login_time < now()-interval '10 minutes' or not exists (
      select 1 from auth.mfa_amr_claims where session_id=p_session and authentication_method='password'
    ) then return 'reauth'; end if;
    if not exists(select 1 from auth.mfa_factors where user_id=p_user and status='verified')
      or exists(select 1 from auth.mfa_amr_claims where session_id=p_session
        and authentication_method in ('totp','mfa/totp') and updated_at>now()-interval '10 minutes')
    then return 'password'; end if;
    return 'mfa';
  end if;

  if p_confirm then
    -- A password-only session cannot mint a trusted browser cookie.
    select f.id into verified_factor from auth.mfa_amr_claims a
      join auth.sessions s on s.id=a.session_id
      join auth.mfa_factors f on f.user_id=s.user_id and f.id=s.factor_id
      where a.session_id=p_session and s.user_id=p_user and s.aal='aal2'
        and f.factor_type='totp' and f.status='verified'
        and a.authentication_method in ('totp','mfa/totp')
        and a.updated_at>now()-interval '2 minutes'
        and (a.updated_at at time zone 'Europe/Warsaw')::date=local_day;
    if not found then return 'mfa'; end if;
    delete from crss_access.daily_devices where valid_until<=now();
    insert into crss_access.daily_devices values(p_device,p_user,verified_factor,v_revision,deadline);
  end if;

  insert into crss_access.daily_sessions(session_id,digest)
    select p_session,d.digest from crss_access.daily_devices d
    join auth.mfa_factors f on f.id=d.factor_id and f.user_id=d.user_id
    where d.digest=p_device and d.user_id=p_user and d.revision=v_revision
      and d.valid_until>now() and f.status='verified' and f.factor_type='totp'
    on conflict(session_id) do update set digest=excluded.digest;
  if found then return 'ok'; end if;
  return 'mfa';
end $$;
revoke all on function public.crss_login_step(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.crss_login_step(uuid,uuid,text,boolean) to service_role;

-- Protect direct Data API calls (including RPC) and Storage independently of Next.js.
create or replace function public.crss_session_allowed()
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists(select 1 from crss_access.mfa_rollout)
    or crss_access.allowed(auth.uid(),(auth.jwt()->>'session_id')::uuid)
$$;
revoke all on function public.crss_session_allowed() from public,anon;
grant execute on function public.crss_session_allowed() to authenticated;

create or replace function public.crss_check_session()
returns void language plpgsql set search_path = '' as $$
begin
  if current_user='authenticated' then
    if not public.crss_session_allowed() then
      raise insufficient_privilege using message='CRSS: authentication required';
    end if;
  end if;
end $$;
grant execute on function public.crss_check_session() to anon,authenticated,service_role;

do $$
begin
  if exists(select from pg_db_role_setting s cross join lateral unnest(s.setconfig) cfg
    where s.setrole='authenticator'::regrole and cfg like 'pgrst.db_pre_request=%'
      and cfg<>'pgrst.db_pre_request=public.crss_check_session') then
    raise exception 'Existing Data API hook must be preserved';
  end if;
end $$;
alter role authenticator set pgrst.db_pre_request = 'public.crss_check_session';
notify pgrst, 'reload config';

drop policy if exists crss_daily_mfa on storage.objects;
create policy crss_daily_mfa on storage.objects as restrictive for all to authenticated
  using ((select public.crss_session_allowed()));
