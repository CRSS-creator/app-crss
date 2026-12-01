CREATE OR REPLACE FUNCTION public.ensure_invoice_for_settlement(public_settlement_id uuid, public_invoice_date date DEFAULT CURRENT_DATE)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  settlement_record public.rozliczenia_miesieczne;
  client_record public.klienci;
  payroll_record public.rozliczenia_miesieczne;
  payroll_period date;
  settlement_period date;
  invoice_date date := coalesce(public_invoice_date, current_date);
  invoice_record public.faktury;
  fee_record record;
  month_label text;
  subscription_net numeric(12, 2);
  subscription_vat numeric(12, 2);
  subscription_gross numeric(12, 2);
  payroll_net numeric(12, 2);
  payroll_vat numeric(12, 2);
  payroll_gross numeric(12, 2);
  extra_documents_count integer;
  extra_documents_net numeric(12, 2);
  extra_documents_vat numeric(12, 2);
  extra_documents_gross numeric(12, 2);
  extra_net numeric(12, 2);
  extra_vat numeric(12, 2);
  extra_gross numeric(12, 2);
  total_net numeric(12, 2);
  total_vat numeric(12, 2);
  total_gross numeric(12, 2);
  invoice_description_parts text[] := array[]::text[];
  invoice_description text;
  previous_refresh text := current_setting('crss.fee_refresh',true);
begin
  select *
  into settlement_record
  from public.rozliczenia_miesieczne
  where id = public_settlement_id;

  if not found then
    return null;
  end if;

  select *
  into client_record
  from public.klienci
  where id = settlement_record.klient_id;

  if not found then
    return null;
  end if;

  if regexp_replace(coalesce(client_record.nip, ''), '[^0-9]', '', 'g')
    in ('7851816159', '7851821195') then
    return null;
  end if;

  settlement_period := date_trunc('month', settlement_record.okres)::date;
  -- MKS August and September 2026 wait for the completed settlement.
  if (regexp_replace(coalesce(client_record.nip, ''), '[^0-9]', '', 'g') = '9721378590'
        and date_trunc('month', settlement_period)::date in (date '2026-08-01',date '2026-09-01'))
    and settlement_record.status_ksiegowosci is distinct from 'podatki_wyslane' then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(client_record.id::text,0));
  select * into invoice_record from public.faktury
  where klient_id=client_record.id and okres=settlement_period
    and kategoria='standardowa' and status<>'anulowana'
    and (wfirma_id is not null or status<>'szkic' or wfirma_sync_status='w_kolejce')
  order by created_at limit 1 for update;
  if found then return invoice_record.id; end if;
  perform set_config('crss.fee_refresh','on',true);
  perform public.sync_document_overage_fee(s.id)
  from public.rozliczenia_miesieczne s
  where s.klient_id=client_record.id and s.okres<=settlement_period
  order by s.okres,s.id;

  month_label := public.polish_month_label(settlement_period);

  subscription_net := round(coalesce(client_record.abonament, 0), 2);
  if client_record.kilka_abonamentow and settlement_period >= client_record.abonamenty_od
    and client_record.model_fakturowania = 'z_dolu' then
    select round(t.abonament, 2) into subscription_net
      from public.subscription_tier_for_documents(client_record.abonamenty_progi, settlement_record.liczba_dokumentow) t;
  end if;
  subscription_vat := round(subscription_net * 0.23, 2);
  subscription_gross := subscription_net + subscription_vat;

  -- Subscription is billed for the invoice period; payroll follows actual completed counts.
  payroll_period := case when client_record.model_fakturowania = 'z_gory'
    then (settlement_period - interval '1 month')::date else settlement_period end;
  select * into payroll_record from public.rozliczenia_miesieczne
  where klient_id=client_record.id and okres=payroll_period;

  payroll_net := round(
    greatest(coalesce(payroll_record.liczba_pracownikow, 0), 0) * coalesce(client_record.koszt_obslugi_pracownika, 0)
    + greatest(coalesce(payroll_record.liczba_zleceniobiorcow, 0), 0) * coalesce(client_record.koszt_obslugi_zleceniobiorcy, 0),
    2
  );
  -- Do not bill a service month already charged under the previous same-month rule.
  if client_record.model_fakturowania = 'z_gory' and exists (
    select 1 from public.faktury prior_invoice join public.faktury_pozycje p on p.faktura_id=prior_invoice.id
    where prior_invoice.klient_id=client_record.id and prior_invoice.okres=payroll_period
      and prior_invoice.status <> 'anulowana'
      and (prior_invoice.wfirma_id is not null or prior_invoice.status <> 'szkic' or prior_invoice.wfirma_sync_status='w_kolejce')
      and p.source_key='kadry' and p.nazwa='Usługa kadrowa za miesiąc ' || public.polish_month_label(payroll_period)
      and p.kwota_netto>0
  ) then payroll_net := 0; end if;
  payroll_vat := round(payroll_net * 0.23, 2);
  payroll_gross := payroll_net + payroll_vat;


  -- No subscription and no billable services: do not create a zero-value draft.
  if subscription_net <= 0
    and not (coalesce(client_record.obsluga_kadrowa, false) and payroll_net > 0)
    and not exists (
      select 1
      from public.rozliczenia_oplaty_dodatkowe fee
      join public.rozliczenia_miesieczne origin on origin.id = fee.rozliczenie_id
      where origin.klient_id = client_record.id
        and fee.billing_period <= settlement_period
        and fee.billing_hold_reason is null
        and round(fee.kwota_netto * fee.ilosc, 2) > 0
        and (fee.faktura_id is null or exists (
          select 1 from public.faktury draft
          where draft.id = fee.faktura_id
            and draft.klient_id = client_record.id
            and draft.okres = settlement_period
            and draft.automatyczna
            and draft.status = 'szkic'
            and draft.wfirma_id is null
            and draft.wfirma_sync_status in ('nie_wyslano', 'blad')
        ))
    ) then
    perform set_config('crss.fee_refresh', coalesce(previous_refresh, ''), true);
    return null;
  end if;

  extra_documents_count := case
    when coalesce(client_record.limit_dokumentow, 0) > 0
      and coalesce(client_record.koszt_dodatkowego_dokumentu, 0) > 0
    then greatest(
      coalesce(settlement_record.liczba_dokumentow, 0) - coalesce(client_record.limit_dokumentow, 0),
      0
    )
    else 0
  end;
  extra_documents_net := round(extra_documents_count * coalesce(client_record.koszt_dodatkowego_dokumentu, 0), 2);
  extra_documents_vat := round(extra_documents_net * 0.23, 2);
  extra_documents_gross := extra_documents_net + extra_documents_vat;

  if coalesce(client_record.obsluga_kadrowa, false) and payroll_net > 0 then
    invoice_description_parts := invoice_description_parts || format(
      'Liczba pracowników wg umów: pracownicy: %s, zleceniobiorcy: %s.',
      coalesce(payroll_record.liczba_pracownikow, 0),
      coalesce(payroll_record.liczba_zleceniobiorcow, 0)
    );
  end if;


  invoice_description := nullif(array_to_string(invoice_description_parts, E'\n'), '');

  select * into invoice_record from public.faktury
  where klient_id=client_record.id and okres=settlement_period and automatyczna
  for update;
  if found then
    update public.faktury set
      kontrahent_nazwa=coalesce(client_record.nazwa,'Klient'),
      kontrahent_nip=client_record.nip, kontrahent_email=client_record.email,
      data_wystawienia=invoice_date, data_sprzedazy=settlement_period,
      opis=case when opis_reczny then opis else invoice_description end
    where id=invoice_record.id returning * into invoice_record;
  else
  insert into public.faktury (
    klient_id,
    typ,
    status,
    zrodlo,
    data_wystawienia,
    data_sprzedazy,
    termin_platnosci,
    okres,
    automatyczna,
    kontrahent_nazwa,
    kontrahent_nip,
    kontrahent_email,
    waluta,
    kwota_netto,
    kwota_vat,
    kwota_brutto,
    opis,
    wfirma_sync_status,
    created_by
  )
  values (
    client_record.id,
    'sprzedaz',
    'szkic',
    'aplikacja',
    invoice_date,
    settlement_period,
    case
      when regexp_replace(coalesce(client_record.nip, ''), '\D', '', 'g') in ('5273158702', '5273221116')
        then (date_trunc('month', settlement_period)::date + interval '1 month' + interval '13 days')::date
      else (invoice_date + interval '7 days')::date
    end,
    settlement_period,
    true,
    coalesce(client_record.nazwa, 'Klient'),
    client_record.nip,
    client_record.email,
    'PLN',
    subscription_net,
    subscription_vat,
    subscription_gross,
    invoice_description,
    'nie_wyslano',
    auth.uid()
  )
  on conflict (klient_id, okres) where automatyczna = true and klient_id is not null and okres is not null
  do update set
    kontrahent_nazwa = excluded.kontrahent_nazwa,
    kontrahent_nip = excluded.kontrahent_nip,
    kontrahent_email = excluded.kontrahent_email,
    data_wystawienia = excluded.data_wystawienia,
    data_sprzedazy = excluded.data_sprzedazy,
    termin_platnosci = excluded.termin_platnosci,
    opis = case when faktury.opis_reczny then faktury.opis else excluded.opis end
  returning * into invoice_record;
  end if;

  delete from public.faktury_pozycje p using public.rozliczenia_oplaty_dodatkowe f
  where p.faktura_id=invoice_record.id and p.rozliczenie_oplata_id=f.id
    and (f.kwota_netto*f.ilosc<=0 or f.billing_period>settlement_period or f.billing_hold_reason is not null);
  update public.rozliczenia_oplaty_dodatkowe f set faktura_id=null,fakturowane_at=null
  where f.faktura_id=invoice_record.id and not exists
    (select 1 from public.faktury_pozycje p where p.rozliczenie_oplata_id=f.id and p.faktura_id=invoice_record.id);

  delete from public.faktury_pozycje
  where faktura_id = invoice_record.id
    and source_key in ('kadry', 'dodatkowe_dokumenty')
    and not reczna_edycja;

  insert into public.faktury_pozycje (
    faktura_id,
    source_key,
    nazwa,
    ilosc,
    jednostka,
    cena_netto,
    stawka_vat,
    kwota_netto,
    kwota_vat,
    kwota_brutto,
    sort_order
  )
  values (
    invoice_record.id,
    'abonament',
    'Abonament księgowy za miesiąc ' || month_label,
    1,
    'szt.',
    subscription_net,
    '23%',
    subscription_net,
    subscription_vat,
    subscription_gross,
    0
  )
  on conflict (faktura_id, source_key) where source_key is not null
  do update set
    nazwa = case when faktury_pozycje.reczna_edycja then faktury_pozycje.nazwa else excluded.nazwa end,
    jednostka = excluded.jednostka,
    cena_netto = excluded.cena_netto,
    kwota_netto = excluded.kwota_netto,
    kwota_vat = excluded.kwota_vat,
    kwota_brutto = excluded.kwota_brutto
  where not faktury_pozycje.reczna_edycja;

  if coalesce(client_record.obsluga_kadrowa, false) and payroll_net > 0 then
    insert into public.faktury_pozycje (
      faktura_id,
      source_key,
      nazwa,
      ilosc,
      jednostka,
      cena_netto,
      stawka_vat,
      kwota_netto,
      kwota_vat,
      kwota_brutto,
      sort_order
    )
    values (
      invoice_record.id,
      'kadry',
      'Usługa kadrowa za miesiąc ' || public.polish_month_label(payroll_period),
      1,
      'szt.',
      payroll_net,
      '23%',
      payroll_net,
      payroll_vat,
      payroll_gross,
      10
    )
    on conflict (faktura_id, source_key) where source_key is not null
    do update set
      nazwa = case when faktury_pozycje.reczna_edycja then faktury_pozycje.nazwa else excluded.nazwa end,
      jednostka = excluded.jednostka,
      cena_netto = excluded.cena_netto,
      kwota_netto = excluded.kwota_netto,
      kwota_vat = excluded.kwota_vat,
      kwota_brutto = excluded.kwota_brutto
  where not faktury_pozycje.reczna_edycja;
  end if;

  for fee_record in
    select
      fee.*,
      fee_settlement.okres as fee_period,
      fee_client.nazwa as fee_client_name
    from public.rozliczenia_oplaty_dodatkowe fee
    join public.rozliczenia_miesieczne fee_settlement on fee_settlement.id = fee.rozliczenie_id
    join public.klienci fee_client on fee_client.id = fee_settlement.klient_id
    where fee_settlement.klient_id = client_record.id
      and fee.billing_period <= settlement_period
      and fee.billing_hold_reason is null
      and fee.kwota_netto * fee.ilosc > 0
      and (fee.faktura_id is null or fee.faktura_id = invoice_record.id)
    order by date_trunc('month', fee_settlement.okres)::date, fee.created_at
  loop
    if nullif(trim(coalesce(fee_record.uwagi, '')), '') is not null then
      invoice_description_parts := invoice_description_parts || (
        case when fee_record.billing_origin = 'documents' then '' else 'Usługa dodatkowa: ' end || trim(fee_record.uwagi)
      );
    end if;

    extra_net := round(coalesce(fee_record.kwota_netto, 0) * coalesce(fee_record.ilosc, 1), 2);
    extra_vat := round(extra_net * 0.23, 2);
    extra_gross := extra_net + extra_vat;

    insert into public.faktury_pozycje (
      faktura_id,
      source_key,
      rozliczenie_oplata_id,
      nazwa,
      ilosc,
      jednostka,
      cena_netto,
      stawka_vat,
      kwota_netto,
      kwota_vat,
      kwota_brutto,
      sort_order,
      cfo_przychod_kategoria
    )
    values (
      invoice_record.id,
      'oplata:' || fee_record.id::text,
      fee_record.id,
      fee_record.nazwa,
      coalesce(fee_record.ilosc, 1),
      'szt.',
      coalesce(fee_record.kwota_netto, 0),
      '23%',
      extra_net,
      extra_vat,
      extra_gross,
      100,
      null
    )
    on conflict (rozliczenie_oplata_id) where rozliczenie_oplata_id is not null
    do update set
      nazwa = case when faktury_pozycje.reczna_edycja then faktury_pozycje.nazwa else excluded.nazwa end,
      ilosc = excluded.ilosc,
      jednostka = excluded.jednostka,
      cena_netto = excluded.cena_netto,
      kwota_netto = excluded.kwota_netto,
      kwota_vat = excluded.kwota_vat,
      kwota_brutto = excluded.kwota_brutto,
      cfo_przychod_kategoria = coalesce(excluded.cfo_przychod_kategoria, faktury_pozycje.cfo_przychod_kategoria);

    if not exists (select 1 from public.faktury_pozycje
      where faktura_id=invoice_record.id and rozliczenie_oplata_id=fee_record.id
        and kwota_netto=extra_net) then
      raise exception 'Nie zapisano pozycji opłaty %. Faktura nie została zmieniona.', fee_record.id;
    end if;
    update public.rozliczenia_oplaty_dodatkowe
    set faktura_id = invoice_record.id,
        fakturowane_at = null
    where id = fee_record.id
      and (faktura_id is null or faktura_id = invoice_record.id);
  end loop;

  select
    coalesce(sum(position.kwota_netto), 0),
    coalesce(sum(position.kwota_vat), 0),
    coalesce(sum(position.kwota_brutto), 0)
  into total_net, total_vat, total_gross
  from public.faktury_pozycje position
  where position.faktura_id = invoice_record.id;

  invoice_description := nullif(array_to_string(invoice_description_parts, E'\n'), '');

  update public.faktury
  set kwota_netto = total_net,
      kwota_vat = total_vat,
      kwota_brutto = total_gross,
      opis = case when opis_reczny then opis else invoice_description end
  where id = invoice_record.id;

  update public.rozliczenia_miesieczne
  set faktura_wystawiona = true
  where id = settlement_record.id
    and faktura_wystawiona is distinct from true;

  perform set_config('crss.fee_refresh',coalesce(previous_refresh,''),true);
  return invoice_record.id;
end;
$function$
