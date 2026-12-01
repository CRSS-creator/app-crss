begin;
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='owner' limit 1),true);
select set_config('request.jwt.claims',jsonb_build_object('sub',(select id from public.profiles where role='owner' limit 1),'role','authenticated')::text,true);
do $test$
declare cid uuid; sid uuid; fid uuid; issued_id uuid; snapshot jsonb;
begin
 insert into public.klienci(nazwa,nip,abonament,model_fakturowania,obsluga_kadrowa,koszt_obslugi_pracownika,koszt_obslugi_zleceniobiorcy,pierwszy_okres_rozliczeniowy,status_klienta)
 values('Payroll regression fixture','1111111111',750,'z_gory',true,75,50,'2026-10-01','Onboarding') returning id into cid;
 insert into public.rozliczenia_miesieczne(klient_id,okres)
 select cid,period from (values(date '2026-10-01'),(date '2026-11-01')) periods(period)
 where not exists(select 1 from public.rozliczenia_miesieczne r where r.klient_id=cid and r.okres=period);
 update public.rozliczenia_miesieczne set liczba_pracownikow=case when okres='2026-10-01' then 3 else 0 end,liczba_zleceniobiorcow=0 where klient_id=cid;
 select id into sid from public.rozliczenia_miesieczne where klient_id=cid and okres='2026-11-01';
 fid:=public.ensure_invoice_for_settlement(sid,current_date);
 if not exists(select 1 from public.faktury_pozycje where faktura_id=fid and source_key='kadry' and kwota_netto=225 and nazwa like '%październik 2026') then raise exception 'Previous month payroll failed'; end if;
 if (select kwota_netto from public.faktury where id=fid)<>975 then raise exception 'Incorrect total'; end if;
 perform public.ensure_invoice_for_settlement(sid,current_date);
 if (select count(*) from public.faktury_pozycje where faktura_id=fid and source_key='kadry')<>1 then raise exception 'Duplicate payroll'; end if;
 update public.rozliczenia_miesieczne set liczba_pracownikow=4,liczba_zleceniobiorcow=2 where klient_id=cid and okres='2026-10-01';
 perform public.ensure_invoice_for_settlement(sid,current_date);
 if (select kwota_netto from public.faktury_pozycje where faktura_id=fid and source_key='kadry')<>400 then raise exception 'Rates failed'; end if;
 update public.klienci set model_fakturowania='z_dolu' where id=cid;
 perform public.ensure_invoice_for_settlement(sid,current_date);
 if exists(select 1 from public.faktury_pozycje where faktura_id=fid and source_key='kadry') then raise exception 'Arrears incorrectly used prior month'; end if;
 -- Historical payroll already charged under the old rule must not be charged again.
 issued_id:=public.ensure_invoice_for_settlement((select id from public.rozliczenia_miesieczne where klient_id=cid and okres='2026-10-01'),current_date);
 update public.faktury set status='wystawiona' where id=issued_id;
 select to_jsonb(f) into snapshot from public.faktury f where id=issued_id;
 update public.klienci set model_fakturowania='z_gory' where id=cid;
 perform public.ensure_invoice_for_settlement(sid,current_date);
 if exists(select 1 from public.faktury_pozycje where faktura_id=fid and source_key='kadry') then raise exception 'Already invoiced payroll charged twice'; end if;
 perform public.ensure_invoice_for_settlement((select id from public.rozliczenia_miesieczne where klient_id=cid and okres='2026-10-01'),current_date);
 if (select to_jsonb(f) from public.faktury f where id=issued_id) is distinct from snapshot then raise exception 'Issued invoice changed'; end if;
end;
$test$;
select 'PASS: prior month, rates, totals, idempotency, arrears, historical double-charge protection, issued invoice protection' result;
rollback;
