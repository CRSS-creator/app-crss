-- Only the server can issue or consume links. Retain spent rows for the rolling quota.
create schema if not exists crss_access;
revoke all on schema crss_access from public, anon, authenticated;
create table if not exists crss_access.password_links (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  auth_revision timestamptz,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  spent boolean not null default false
);
alter table crss_access.password_links enable row level security;
revoke all on crss_access.password_links from public, anon, authenticated;
create index if not exists password_links_user_time on crss_access.password_links(user_id, issued_at);

create or replace function public.crss_issue_password_link(
  p_user uuid, p_email text, p_digest text, p_invite boolean
) returns text language plpgsql security definer set search_path = '' as $$
declare revision timestamptz;
begin
  -- Serialize issuance and redemption per account, including concurrent requests.
  select u.updated_at into revision from public.profiles p join auth.users u on u.id=p.id
    where p.id=p_user and p.aktywne is true and lower(p.email)=p_email
      and lower(u.email)=p_email and (u.banned_until is null or u.banned_until <= now())
    for update of p;
  if not found then return 'unavailable'; end if;

  delete from crss_access.password_links where issued_at <= now() - interval '24 hours';
  if (select count(*) from crss_access.password_links
      where user_id=p_user and issued_at > now() - interval '1 hour') >= 3
    then return 'limited'; end if;
  insert into crss_access.password_links(digest,user_id,email,auth_revision,expires_at)
    values (p_digest,p_user,p_email,revision,now() + case when p_invite then interval '24 hours' else interval '30 minutes' end);
  return 'issued';
end $$;

create or replace function public.crss_consume_password_link(p_digest text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  select p.id into target from crss_access.password_links l
    join public.profiles p on p.id=l.user_id
    join auth.users u on u.id=p.id
    where l.digest=p_digest and not l.spent and l.expires_at > now()
      and u.updated_at is not distinct from l.auth_revision
      and lower(p.email)=l.email and lower(u.email)=l.email and p.aktywne is true
      and (u.banned_until is null or u.banned_until <= now())
    for update of p;
  if not found then return null; end if;
  update crss_access.password_links set spent=true
    where digest=p_digest and not spent and expires_at > clock_timestamp();
  if not found then return null; end if;
  update crss_access.password_links set spent=true where user_id=target and not spent;
  return target;
end $$;

revoke all on function public.crss_issue_password_link(uuid,text,text,boolean) from public,anon,authenticated;
revoke all on function public.crss_consume_password_link(text) from public,anon,authenticated;
grant execute on function public.crss_issue_password_link(uuid,text,text,boolean) to service_role;
grant execute on function public.crss_consume_password_link(text) to service_role;
