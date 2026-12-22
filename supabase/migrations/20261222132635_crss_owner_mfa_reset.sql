-- Owner-only operation. No passwords, TOTP secrets, codes or raw JWTs in the log.
create table if not exists crss_access.mfa_reset_requests (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  request_id uuid not null default gen_random_uuid(),
  target_id uuid not null,
  factor_ids uuid[] not null,
  requested_at timestamptz not null default clock_timestamp()
);
create table if not exists crss_access.mfa_reset_log (
  request_id uuid primary key,
  actor_id uuid not null,
  target_id uuid not null,
  session_id uuid not null,
  verified_at timestamptz not null,
  completed_at timestamptz not null default clock_timestamp(),
  unique(session_id,verified_at)
);
alter table crss_access.mfa_reset_requests enable row level security;
alter table crss_access.mfa_reset_log enable row level security;
revoke all on crss_access.mfa_reset_requests, crss_access.mfa_reset_log from public,anon,authenticated;

create schema if not exists crss_mfa_admin;
revoke all on schema crss_mfa_admin from public,anon,authenticated;
grant usage on schema crss_mfa_admin to authenticated;

create or replace function crss_mfa_admin.manage(op text, target uuid, ticket uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  pending crss_access.mfa_reset_requests%rowtype;
  factors uuid[];
  proof timestamptz;
  actor_factor uuid;
begin
  if actor is null or sid is null or not crss_access.allowed(actor,sid)
    or not exists(select from public.profiles where id=actor and aktywne is true and role='owner')
  then raise insufficient_privilege using message='Owner verification required'; end if;

  if op='status' then
    return jsonb_build_object(
      'accounts',(select coalesce(jsonb_object_agg(p.id,jsonb_build_object(
        'registered',f.registered,'active',p.aktywne is true,
        'canReset',p.id<>actor and p.role<>'owner' and f.registered is not null
      )), '{}'::jsonb) from public.profiles p
      cross join lateral (select min(created_at) as registered from auth.mfa_factors
        where user_id=p.id and factor_type='totp' and status='verified') f),
      'history',(select coalesce(jsonb_agg(h order by h.completed_at desc),'[]'::jsonb) from (
        select actor_id,target_id,completed_at from crss_access.mfa_reset_log order by completed_at desc limit 20
      ) h)
    );
  end if;

  -- Recheck and lock both roles at the time of the operation.
  perform 1 from public.profiles where id=actor and aktywne is true and role='owner' for update;
  if not found or target is null or target=actor then raise insufficient_privilege; end if;
  perform 1 from public.profiles where id=target and role<>'owner' for update;
  if not found then raise insufficient_privilege; end if;

  select array_agg(id order by id) into factors from auth.mfa_factors
    where user_id=target and factor_type='totp';
  if not exists(select from auth.mfa_factors where user_id=target and factor_type='totp' and status='verified')
    then raise exception 'No verified TOTP'; end if;

  if op='begin' then
    insert into crss_access.mfa_reset_requests(session_id,target_id,factor_ids)
      values (sid,target,factors)
      on conflict(session_id) do update set request_id=excluded.request_id,
        requested_at=excluded.requested_at,target_id=excluded.target_id,factor_ids=excluded.factor_ids
      returning * into pending;
    return jsonb_build_object('ticket',pending.request_id);
  end if;
  if op is distinct from 'confirm' then raise insufficient_privilege; end if;

  select * into pending from crss_access.mfa_reset_requests
    where session_id=sid and request_id=ticket and target_id=target and factor_ids=factors
      and requested_at>clock_timestamp()-interval '2 minutes' for update;
  if not found then raise insufficient_privilege using message='New request required'; end if;

  -- A daily cookie or a code used for ordinary login cannot confirm a later reset.
  select a.updated_at,f.id into proof,actor_factor from auth.mfa_amr_claims a
    join auth.sessions s on s.id=a.session_id
    join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
    where s.id=sid and s.user_id=actor and s.aal='aal2'
      and f.factor_type='totp' and f.status='verified'
      and a.authentication_method in ('totp','mfa/totp') and a.updated_at>pending.requested_at
    order by a.updated_at desc limit 1;
  if proof is null or actor_factor is null then raise insufficient_privilege using message='Fresh TOTP required'; end if;

  -- One transaction: any error also rolls back the audit entry and session revocation.
  insert into crss_access.mfa_reset_log(request_id,actor_id,target_id,session_id,verified_at)
    values(ticket,actor,target,sid,proof);
  delete from crss_access.mfa_reset_requests where session_id=sid;
  delete from crss_access.daily_devices where user_id=target;
  update crss_access.password_links set spent=true where user_id=target and not spent;
  delete from auth.sessions where user_id=target;
  delete from auth.mfa_factors where user_id=target and factor_type='totp' and id=any(factors);
  if not found or exists(select from auth.mfa_factors where user_id=target and factor_type='totp')
    then raise exception 'Factor changed during reset'; end if;
  return jsonb_build_object('reset',true);
end $$;

revoke all on function crss_mfa_admin.manage(text,uuid,uuid) from public,anon,authenticated;
grant execute on function crss_mfa_admin.manage(text,uuid,uuid) to authenticated;
create or replace function public.crss_owner_mfa(op text, target uuid default null, ticket uuid default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select crss_mfa_admin.manage(op,target,ticket)
$$;
revoke all on function public.crss_owner_mfa(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.crss_owner_mfa(text,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
