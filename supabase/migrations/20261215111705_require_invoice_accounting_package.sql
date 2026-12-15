-- Skip the entire settlement before calculating fees, payroll or creating any lines.
do $migration$
declare
  definition text;
  anchor text;
  guard text;
begin
  definition := pg_get_functiondef('public.ensure_invoice_for_settlement(uuid,date)'::regprocedure);
  anchor := 'settlement_period := date_trunc(''month'', settlement_record.okres)::date;';
  guard := $sql$if coalesce(client_record.abonament, 0) <= 0 then
    return null;
  end if;$sql$;
  if position(anchor in definition)=0 then raise exception 'Unexpected invoice generator'; end if;
  if position(guard in definition)=0 then
    execute replace(definition, anchor, guard || E'\n  ' || anchor);
  end if;

  -- Check again at send time, including manual drafts created before a package was removed.
  definition := pg_get_functiondef('public.claim_invoice_for_billing(uuid)'::regprocedure);
  anchor := 'if i.automatyczna then';
  guard := $sql$if i.klient_id is not null and not exists (
    select 1 from public.klienci k where k.id=i.klient_id and k.abonament>0
  ) then
    raise exception 'Klient nie ma pakietu księgowego. Wysyłka faktury jest zablokowana.';
  end if;$sql$;
  if position(anchor in definition)=0 then raise exception 'Unexpected invoice claim'; end if;
  if position(guard in definition)=0 then
    execute replace(definition, anchor, guard || E'\n  ' || anchor);
  end if;
end
$migration$;

-- Cover direct local inserts and attempts to queue a draft outside the normal RPC.
create or replace function public.require_invoice_accounting_package()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.klient_id is not null and new.zrodlo='aplikacja' and new.typ='sprzedaz'
    and new.wfirma_id is null and new.status <> 'anulowana'
    and (tg_op='INSERT' or new.wfirma_sync_status='w_kolejce'
      or new.klient_id is distinct from old.klient_id
      or (old.status='szkic' and new.status<>'szkic'))
    and not exists (select 1 from public.klienci k where k.id=new.klient_id and k.abonament>0)
  then
    raise exception 'Klient nie ma pakietu księgowego. Wystawienie faktury jest zablokowane.';
  end if;
  return new;
end;
$$;
revoke all on function public.require_invoice_accounting_package() from public,anon,authenticated;
drop trigger if exists require_invoice_accounting_package on public.faktury;
create trigger require_invoice_accounting_package
before insert or update of klient_id,status,wfirma_sync_status on public.faktury
for each row execute function public.require_invoice_accounting_package();
