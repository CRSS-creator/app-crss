-- Keep historical files and records. Fresh databases may already lack the legacy tables.
drop function if exists public.accept_crm_offer(uuid, text);
drop function if exists public.record_crm_offer_decision(uuid, text, text);
drop function if exists public.record_crm_offer_decision(uuid, text, text, text);
drop function if exists public.reset_crm_offer_after_pdf_removal(uuid);
drop function if exists public.schedule_crm_offer_followup(uuid);

do $$
begin
  if to_regclass('public.crm_oferty') is not null then
    drop policy if exists crm_oferty_public_select on public.crm_oferty;
    revoke all on public.crm_oferty from public, anon, authenticated;
  end if;
  if to_regclass('public.crm_oferta_events') is not null then
    revoke all on public.crm_oferta_events from public, anon, authenticated;
  end if;
end $$;

update storage.buckets set public = false where id = 'crm-oferty-pdf';

drop policy if exists crm_offer_pdf_public_read on storage.objects;
drop policy if exists crm_offer_pdf_owner_insert on storage.objects;
drop policy if exists crm_offer_pdf_owner_update on storage.objects;
drop policy if exists crm_offer_pdf_owner_delete on storage.objects;
drop policy if exists crm_offer_pdf_access on storage.objects;
drop policy if exists crm_offer_pdf_guard on storage.objects;

-- Restrict even when another permissive Storage policy also matches.
-- FOR ALL reuses USING as WITH CHECK on inserts and updates.
create policy crm_offer_pdf_guard on storage.objects as restrictive
for all to authenticated
using (
  bucket_id <> 'crm-oferty-pdf' or (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.aktywne is true
        and p.role in ('owner', 'handlowiec')
    )
  )
);

drop policy if exists crm_offer_pdf_no_anon on storage.objects;
create policy crm_offer_pdf_no_anon on storage.objects as restrictive
for all to anon using (bucket_id <> 'crm-oferty-pdf');

create policy crm_offer_pdf_access on storage.objects
for all to authenticated
using (bucket_id = 'crm-oferty-pdf');
