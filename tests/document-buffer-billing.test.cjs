const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const schema = "\ncreate role anon; create role authenticated; create role service_role;\ncreate schema auth;\ncreate function auth.uid() returns uuid language sql as $$select null::uuid$$;\ncreate table klienci (id uuid primary key default gen_random_uuid(), nazwa text default 'Test', nip text,\n email text, abonament numeric default 100, model_fakturowania text default 'z_dolu',\n obsluga_kadrowa boolean default false, limit_dokumentow integer default 10,\n koszt_dodatkowego_dokumentu numeric default 20, koszt_obslugi_pracownika numeric default 0,\n koszt_obslugi_zleceniobiorcy numeric default 0);\ncreate table rozliczenia_miesieczne (id uuid primary key default gen_random_uuid(), klient_id uuid references klienci,\n okres date, status_ksiegowosci text, liczba_dokumentow bigint default 10, liczba_pracownikow integer default 0,\n liczba_zleceniobiorcow integer default 0, faktura_wystawiona boolean default false,\n data_dostarczenia_dokumentow date);\ncreate table faktury (id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),\n numer text, klient_id uuid references klienci, typ text default 'sprzedaz', status text default 'szkic', zrodlo text default 'aplikacja',\n data_wystawienia date, data_sprzedazy date, termin_platnosci date, okres date, automatyczna boolean default false,\n kontrahent_nazwa text, kontrahent_nip text, kontrahent_email text, waluta text, kwota_netto numeric,\n kwota_vat numeric, kwota_brutto numeric, opis text, wfirma_sync_status text default 'nie_wyslano',\n wfirma_sync_error text, wfirma_id text, created_by uuid, kategoria text default 'standardowa');\ncreate unique index auto_invoice on faktury(klient_id,okres)\n where automatyczna=true and klient_id is not null and okres is not null;\ncreate table rozliczenia_oplaty_dodatkowe (id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),\n rozliczenie_id uuid references rozliczenia_miesieczne, oplata_id uuid,nazwa text,kwota_netto numeric,ilosc numeric default 1,\n uwagi text,created_by uuid, faktura_id uuid references faktury on delete set null,fakturowane_at timestamptz);\ncreate table faktury_pozycje (id uuid primary key default gen_random_uuid(),faktura_id uuid references faktury on delete cascade,\n source_key text, rozliczenie_oplata_id uuid references rozliczenia_oplaty_dodatkowe on delete set null,\n nazwa text not null,ilosc numeric,jednostka text,cena_netto numeric,stawka_vat text,kwota_netto numeric,\n kwota_vat numeric,kwota_brutto numeric,sort_order integer,cfo_przychod_kategoria text);\ncreate unique index line_source on faktury_pozycje(faktura_id,source_key) where source_key is not null;\ncreate unique index line_fee on faktury_pozycje(rozliczenie_oplata_id) where rozliczenie_oplata_id is not null;\ncreate function polish_month_label(date) returns text language sql as $$select to_char($1,'YYYY-MM')$$;\ncreate function is_apc_marek_hebel_client(text,text) returns boolean language sql as $$select false$$;\ncreate function is_cassubian_client(text,text) returns boolean language sql as $$select false$$;\ncreate function prevent_duplicate_standard_invoice_draft() returns trigger language plpgsql as $$\nbegin\n if new.status='szkic' and new.zrodlo='aplikacja' and new.wfirma_id is null\n   and new.kategoria='standardowa' and exists(select 1 from faktury i\n     where i.klient_id=new.klient_id and i.okres=new.okres and i.id<>new.id\n       and i.kategoria='standardowa' and i.status<>'anulowana') then\n   raise exception 'Istnieje juz standardowa faktura lub szkic za ten okres.';\n end if;\n return new;\nend $$;\ncreate trigger prevent_duplicate_standard_invoice_draft before insert or update on faktury\nfor each row execute function prevent_duplicate_standard_invoice_draft();\n";
const read = name => readFileSync(join(__dirname, '../supabase/migrations', name), 'utf8');
async function setup(model = 'z_dolu', enabled = true) {
  const db = new PGlite();
  await db.exec(schema);
  await db.exec(read('20260929143601_durable_settlement_fee_billing.sql'));
  await db.exec("alter table faktury add column opis_reczny boolean not null default false; alter table faktury_pozycje add column reczna_edycja boolean not null default false;");
  await db.exec(read('20261105100000_client_subscription_tiers.sql'));
  await db.exec(read('20261209110226_five_document_subscription_buffer.sql'));
  await db.exec(read('20261209110327_subscription_tiers_bigint_document_counts.sql'));
  await db.exec(read('20261210085403_preserve_billed_periods_on_subscription_tier_change.sql'));
  await db.exec(read('20261210115000_document_allowances_and_invoice_descriptions.sql'));
  await db.exec(read('20261215110808_unlimited_document_description.sql'));
  await db.exec(read('20261215111705_require_invoice_accounting_package.sql'));
  const client = (await db.query(`insert into klienci(model_fakturowania, abonament, limit_dokumentow, koszt_dodatkowego_dokumentu, kilka_abonamentow, abonamenty_progi, abonamenty_od)
    values ($1,300,10,15,$2,$3::jsonb,$4) returning id`, [model,enabled, enabled ? '[{"abonament":300,"limit_dokumentow":10},{"abonament":500,"limit_dokumentow":30}]' : '[]', enabled ? '2026-11-01' : null])).rows[0].id;
  async function settlement(period, docs) {
    return (await db.query('insert into rozliczenia_miesieczne(klient_id,okres,liczba_dokumentow) values ($1,$2,$3) returning id', [client,period,docs])).rows[0].id;
  }
  async function invoice(id) { return (await db.query('select ensure_invoice_for_settlement($1) id', [id])).rows[0].id; }
  async function amount(id) { return Number((await db.query('select kwota_netto from faktury where id=$1',[id])).rows[0].kwota_netto); }
  return { db, client, settlement, invoice, amount };
}

test('all tier boundaries include five free documents and highest tier overage excludes the buffer', async () => {
 const {db,client,settlement,invoice,amount}=await setup();
 try {
  await db.query(`update klienci set abonament=1400,limit_dokumentow=50,abonamenty_progi='[{"abonament":1400,"limit_dokumentow":50},{"abonament":1550,"limit_dokumentow":75},{"abonament":1700,"limit_dokumentow":100}]' where id=$1`,[client]);
  for(const [month,docs,expected] of [[11,54,1400],[12,55,1400],[1,56,1550],[2,80,1550],[3,81,1700],[4,105,1700],[5,106,1715]]){
   const period=month<6?`2027-0${month}-01`:`2026-${month}-01`;
   const sid=await settlement(period,docs),id=await invoice(sid);
   assert.equal(await amount(id),expected);
   await invoice(sid);assert.equal(await amount(id),expected);
  }
 }finally{await db.close();}
});
test('standard allowance waives at most two documents and charges the full overage beyond it', async () => {
  const { db, settlement, invoice, amount } = await setup('z_dolu', false);
  try {
    for (const [period, docs, expected] of [
      ['2026-11-01', 12, 300],
      ['2026-12-01', 13, 345],
      ['2027-01-01', 16, 390],
    ]) {
      const sid = await settlement(period, docs);
      const id = await invoice(sid);
      await invoice(sid);
      assert.equal(await amount(id), expected);
      const { rows: [draft] } = await db.query('select opis from faktury where id=$1', [id]);
      const month = period.slice(5, 7) + '/' + period.slice(0, 4);
      assert.equal(draft.opis, 'Limit dokumentów zgodnie z umową: 10, faktycznie dostarczone za okres ' + month + ': ' + docs + '.');
      const { rows } = await db.query(
        'select p.ilosc from faktury_pozycje p join rozliczenia_oplaty_dodatkowe f on f.id=p.rozliczenie_oplata_id where p.faktura_id=$1 and f.billing_origin=$2',
        [id, 'documents'],
      );
      assert.deepEqual(rows.map(row => Number(row.ilosc)), docs > 12 ? [docs - 10] : []);
    }
  } finally {
    await db.close();
  }
});

test('standard draft regeneration replaces legacy document lines and preserves a manual note', async () => {
  const { db, settlement, invoice } = await setup('z_dolu', false);
  try {
    const sid = await settlement('2026-11-01', 16);
    const id = await invoice(sid);
    await db.query('update faktury set opis_reczny=true, opis=$1 where id=$2', [
      'Liczba dostarczonych dokumentów za okres 11/2026: 15.\nLimit dokumentów zgodnie z umową: 10 + bufor 5 dokumentów, faktycznie dostarczone za okres 11/2026: 15.\nNotatka ręczna',
      id,
    ]);
    await invoice(sid);
    await invoice(sid);
    const { rows: [draft] } = await db.query('select opis from faktury where id=$1', [id]);
    assert.equal(draft.opis, 'Limit dokumentów zgodnie z umową: 10, faktycznie dostarczone za okres 11/2026: 16.\nNotatka ręczna');
  } finally {
    await db.close();
  }
});

test('advance billing carries only tier differences, once, and issued invoices remain unchanged',async()=>{
 const {db,settlement,invoice,amount}=await setup('z_gory');
 try{
  const november=await settlement('2026-11-01',36);
  const first=await invoice(november);assert.equal(await amount(first),300);
  await db.query("update faktury set status='wystawiona',wfirma_id='issued' where id=$1",[first]);
  await invoice(november);assert.equal(await amount(first),300);
  const december=await settlement('2026-12-01',5);
  const next=await invoice(december);assert.equal(await amount(next),515);
  await invoice(december);assert.equal(await amount(next),515);
 }finally{await db.close();}
});



test('issued periods before tier activation do not acquire new document charges',async()=>{
 const {db,client,settlement,invoice,amount}=await setup();
 try{
  const sid=await settlement('2026-10-01',10),id=await invoice(sid);
  await db.query("update faktury set status='wystawiona',wfirma_id='issued' where id=$1",[id]);
  const before=await amount(id);
  await db.query("update rozliczenia_miesieczne set liczba_dokumentow=54 where id=$1",[sid]);
  await db.query("select sync_document_overage_fee($1)",[sid]);
  assert.equal(await amount(id),before);
  assert.equal((await db.query("select count(*)::int n from rozliczenia_oplaty_dodatkowe where rozliczenie_id=$1 and billing_origin='documents' and billing_hold_reason is null",[sid])).rows[0].n,0);
 }finally{await db.close();}
});
test('document counts are included once, including manually edited descriptions',async()=>{
 const {db,settlement,invoice}=await setup();
 try{
  const sid=await settlement('2026-11-01',14),id=await invoice(sid);
  await db.query("update faktury set opis_reczny=true,opis='Custom text' where id=$1",[id]);
  await invoice(sid);await invoice(sid);
  const description=(await db.query("select opis from faktury where id=$1",[id])).rows[0].opis;
  assert.ok(description.includes("Liczba dostarczonych dokumentów za okres 11/2026: 14."));
  assert.ok(description.includes('Custom text'));
  assert.equal(description.split('Liczba dostarczonych dokumentów').length-1,1);
 }finally{await db.close();}
});

test('advance invoice includes the preceding service month payroll and remains idempotent',async()=>{
 const {db,client,settlement,invoice,amount}=await setup('z_gory');
 try{
  await db.query('update klienci set obsluga_kadrowa=true,koszt_obslugi_pracownika=75,koszt_obslugi_zleceniobiorcy=50 where id=$1',[client]);
  const october=await settlement('2026-10-01',5);
  await db.query('update rozliczenia_miesieczne set liczba_pracownikow=3 where id=$1',[october]);
  const november=await settlement('2026-11-01',5),id=await invoice(november);
  assert.equal(await amount(id),525);
  const payroll=(await db.query("select kwota_netto,nazwa from faktury_pozycje where faktura_id=$1 and source_key='kadry'",[id])).rows[0];
  assert.equal(Number(payroll.kwota_netto),225);assert.match(payroll.nazwa,/2026-10/);
  await invoice(november);assert.equal(await amount(id),525);
 }finally{await db.close();}
});

test('unlimited contracts show only document count and preserve draft notes and amounts', async () => {
  const {db,client,settlement,invoice,amount}=await setup('z_dolu',false);
  try {
    await db.query('update klienci set limit_dokumentow=null where id=$1',[client]);
    const sid=await settlement('2026-11-01',23);
    const id=await invoice(sid);
    const description=async () => (await db.query('select opis from faktury where id=$1',[id])).rows[0].opis;
    const expected='Liczba dostarczonych dokumentów za okres 11/2026: 23.';
    assert.equal(await description(),expected);
    assert.equal(await amount(id),300);
    await db.query('update faktury set opis=$1 where id=$2',['Limit dokumentów zgodnie z umową: brak limitu, faktycznie dostarczone za okres 11/2026: 23.\nNotatka',id]);
    await db.exec(read('20261215110808_unlimited_document_description.sql'));
    assert.equal(await description(),expected+'\nNotatka');
    await db.query('update klienci set limit_dokumentow=0 where id=$1',[client]);
    await invoice(sid);
    assert.equal(await description(),expected);
    assert.equal(await amount(id),300);
  } finally { await db.close(); }
});


test('no accounting package blocks late delivery and all other fees for both billing models', async () => {
  for (const model of ['z_dolu','z_gory']) {
    const {db,client,settlement,invoice}=await setup(model,false);
    try {
      for (const [month,price] of [['11',null],['12',0]]) {
        await db.query('update klienci set abonament=$1 where id=$2',[price,client]);
        const sid=await settlement('2026-'+month+'-01',45);
        await db.query(`insert into rozliczenia_oplaty_dodatkowe(rozliczenie_id,nazwa,kwota_netto)
          values ($1,'Nieterminowe dostarczenie dokumentów',150),($1,'Inna usługa',240)`,[sid]);
        assert.equal(await invoice(sid),null);
        assert.equal(await invoice(sid),null);
        assert.equal((await db.query('select * from faktury')).rows.length,0);
        assert.equal((await db.query('select * from faktury_pozycje')).rows.length,0);
        assert.equal((await db.query('select * from rozliczenia_oplaty_dodatkowe where faktura_id is not null')).rows.length,0);
      }
    } finally {await db.close();}
  }
});

test('removing a package blocks old drafts, direct creation and queueing, but not imported invoices',async()=>{
  const {db,client,settlement,invoice}=await setup('z_dolu',false);
  try {
    const id=await invoice(await settlement('2026-11-01',10));
    assert.ok(id);
    await db.query('update klienci set abonament=null where id=$1',[client]);
    await assert.rejects(db.query('select claim_invoice_for_billing($1)',[id]),/pakietu księgowego/);
    await assert.rejects(db.query("update faktury set wfirma_sync_status='w_kolejce' where id=$1",[id]),/pakietu księgowego/);
    await assert.rejects(db.query("insert into faktury(klient_id,okres) values ($1,'2026-12-01')",[client]),/pakietu księgowego/);
    await db.query("insert into faktury(klient_id,okres,zrodlo,wfirma_id,status) values ($1,'2026-09-01','wfirma','123','wystawiona')",[client]);
    assert.equal((await db.query('select wfirma_sync_status from faktury where id=$1',[id])).rows[0].wfirma_sync_status,'nie_wyslano');
  } finally {await db.close();}
});

