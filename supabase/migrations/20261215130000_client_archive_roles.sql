-- Keep existing client assignments in force. Only managers and owners can read former client cards.
drop policy if exists client_archive_read on public.klienci;
create policy client_archive_read on public.klienci as restrictive for select to authenticated
using (lower(btrim(status_klienta)) in ('aktywny','onboarding')
  or (select public.current_user_role()) in ('owner','manager'));

drop policy if exists client_archive_edit on public.klienci;
create policy client_archive_edit on public.klienci as restrictive for update to authenticated
using (lower(btrim(status_klienta)) in ('aktywny','onboarding')
  or (select public.current_user_role()) in ('owner','manager'));

-- Preserve the identity of settled A1 records without exposing the full archive.
create or replace function public.archived_a1_client_labels(client_ids uuid[])
returns table(id uuid, nazwa text, nip text, email text, profiles jsonb)
language sql stable security definer set search_path = '' as $$
  select k.id, k.nazwa::text, k.nip::text, k.email::text,
    jsonb_build_object('full_name',p.full_name,'email',p.email)
  from public.klienci k
  left join public.profiles p on p.id=k.opiekun_id
  where k.id=any(client_ids)
    and public.can_access_client(k.id)
    and exists (select 1 from public.profiles u where u.id=auth.uid() and u.aktywne)
    and exists (select 1 from public.kadry_a1 a where a.klient_id=k.id and a.rozliczona_at is not null);
$$;
revoke all on function public.archived_a1_client_labels(uuid[]) from public, anon;
grant execute on function public.archived_a1_client_labels(uuid[]) to authenticated;
