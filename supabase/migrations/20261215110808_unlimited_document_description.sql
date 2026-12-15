do $migration$
declare
  definition text := pg_get_functiondef('public.ensure_invoice_for_settlement(uuid,date)'::regprocedure);
  old_case text := $old$document_description := case
    when client_record.kilka_abonamentow and settlement_period >= client_record.abonamenty_od then$old$;
  new_case text := $new$document_description := case
    when coalesce(client_record.limit_dokumentow, 0) <= 0
      or (client_record.kilka_abonamentow and settlement_period >= client_record.abonamenty_od) then$new$;
begin
  if position(old_case in definition) > 0 then
    definition := replace(definition, old_case, new_case);
    execute replace(definition, $$coalesce(client_record.limit_dokumentow::text, 'brak limitu')$$, 'client_record.limit_dokumentow::text');
  elsif position(new_case in definition) = 0 then
    raise exception 'Unexpected invoice description format';
  end if;
end
$migration$;

-- Replace only generated text, keeping the recorded count and other lines intact.
update public.faktury f
set opis = regexp_replace(f.opis,
  '^Limit dokumentów zgodnie z umową: (brak limitu|0), faktycznie dostarczone za okres ',
  'Liczba dostarczonych dokumentów za okres ', 'gn')
from public.klienci k
where k.id = f.klient_id and coalesce(k.limit_dokumentow, 0) <= 0
  and f.automatyczna and f.kategoria = 'standardowa' and not f.opis_reczny
  and f.status = 'szkic' and f.wfirma_id is null and f.wfirma_sync_status = 'nie_wyslano'
  and f.opis ~ '(?n)^Limit dokumentów zgodnie z umową: (brak limitu|0), faktycznie dostarczone za okres ';
