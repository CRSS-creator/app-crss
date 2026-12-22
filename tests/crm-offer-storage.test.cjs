const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('legacy PDF archive is private, active sales and owner only, preserving other buckets', async () => {
  const db = new PGlite();
  const migration = readFileSync('supabase/migrations/20261222122915_retire_offer_delivery_private_pdfs.sql', 'utf8');
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema storage;
      create schema auth;
      create function auth.uid() returns text language sql as
        $$ select current_setting('fixture.uid', true) $$;
      create table profiles(id text, role text, aktywne boolean);
      insert into profiles values ('1','owner',true),('2','handlowiec',true),
        ('3','admin',true),('4','handlowiec',false),('5','owner',false);
      create table storage.buckets(id text, public boolean);
      create table storage.objects(bucket_id text, name text);
      insert into storage.buckets values ('crm-oferty-pdf',true),('other',true);
      insert into storage.objects values ('crm-oferty-pdf','saved'),('other','unrelated');
      alter table storage.objects enable row level security;
      grant usage on schema storage, auth to anon, authenticated;
      grant select on profiles to authenticated;
      grant select, insert, update, delete on storage.objects to anon, authenticated;
      create policy crm_offer_pdf_public_read on storage.objects for select using (true);
      create policy unrelated on storage.objects using (bucket_id='other');
      create table crm_oferty(id int);
      create table crm_oferta_events(id int);
      insert into crm_oferty values (1);
      grant select on crm_oferty to anon, authenticated;
      create function accept_crm_offer(uuid,text) returns int language sql as $$select 1$$;
    `);
    const rows = async sql => (await db.query(sql)).rows;
    const visible = () => rows("select name from storage.objects where bucket_id='crm-oferty-pdf'");
    await db.exec('set role anon');
    assert.equal((await visible()).length, 1);
    await db.exec('reset role');
    await db.exec(migration);
    await db.exec(migration);
    assert.deepEqual(await rows('select public from storage.buckets order by id'), [{public:false},{public:true}]);
    assert.deepEqual(await rows('select * from crm_oferty'), [{id:1}]);
    assert.deepEqual(await rows("select to_regprocedure('accept_crm_offer(uuid,text)') as f"), [{f:null}]);
    for (const id of [0,1,2,3,4,5,6]) {
      await db.exec(`set role ${id ? 'authenticated' : 'anon'}; set fixture.uid = '${id}'`);
      const allowed = id === 1 || id === 2;
      assert.deepEqual(await visible(), allowed ? [{name:'saved'}] : []);
      assert.equal((await rows("select * from storage.objects where bucket_id='other'")).length,1);
      await assert.rejects(rows('select * from crm_oferty'), /permission denied/);
      const add = "insert into storage.objects values ('crm-oferty-pdf','new')";
      if (allowed) await db.exec(add);
      else await assert.rejects(db.exec(add), /row-level security/);
      for (const sql of ["update storage.objects set name='new'","delete from storage.objects"]) {
        const result = await rows(sql+" where bucket_id='crm-oferty-pdf' and name <> 'saved' returning name");
        assert.equal(result.length,Number(allowed));
      }
      await db.exec('reset role');
    }
    await db.exec('drop table crm_oferty, crm_oferta_events');
    await db.exec(migration);
    assert.deepEqual(await visible(), [{name:'saved'}]);
  } finally { await db.close(); }
});
