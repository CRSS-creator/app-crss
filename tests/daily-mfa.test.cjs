const {test} = require('node:test');
const assert = require('node:assert/strict');
const {PGlite} = require('@electric-sql/pglite');
const {readFileSync,readdirSync} = require('node:fs');
const {load} = require('./helpers/typescript.cjs');
const policy = load('src/lib/passwordPolicy.ts', {}, { TextEncoder });

test('password policy permits longer phrases without whitespace and rejects whitespace anywhere',()=>{
  for (const value of ['12345678901','123456789012 ','a b-1234567890','12345678901\t2','12345678901\u00a02','ą'.repeat(37)]) {
    assert.ok(policy.passwordError(value));
  }
  assert.equal(policy.passwordError('123456789012'),null);
  assert.equal(policy.passwordError('dłuzsze-Hasło-CRSS'),null);
});

test('server forces a real password change before recording the new policy and signs out', async()=>{
  const changes=[], signouts=[];
  const admin={auth:{getUser:async()=>({data:{user:{id:'employee',app_metadata:{}}}}),
    admin:{updateUserById:async(id,body)=>{changes.push(body);return{};},signOut:async(...args)=>signouts.push(args)}}};
  const route=load('src/app/api/admin/users/password-change/route.ts',{
    'next/server':{NextResponse:Response},'@supabase/supabase-js':{createClient:()=>admin},'@/lib/passwordPolicy':policy
  },{process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'fake'}},
    fetch:async(_,init)=>JSON.parse(init.body).password==='OldPass12345'?Response.json({error_code:'same_password'},{status:422}):Response.json({})});
  const post=password=>route.POST({headers:new Headers({authorization:'Bearer test'}),json:async()=>({password})});
  assert.equal((await post('OldPass12345')).status,400);
  assert.equal((await post('spaced pass1')).status,400);
  assert.equal(changes.length,0);
  assert.equal((await post('ChangedPass12')).status,200);
  assert.ok(changes[0].app_metadata.crss_password_v3);
  assert.deepEqual(signouts,[['test','global']]);
});

test('MFA gates the Data API and Storage, remembers one browser until Warsaw midnight, and respects revocation', async()=>{
  const db=new PGlite();
  const user='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
  const sid='33333333-3333-4333-8333-333333333333', next='44444444-4444-4444-8444-444444444444';
  const factor='55555555-5555-4555-8555-555555555555', device='a'.repeat(64);
  try{
    await db.exec(`
      create role anon; create role authenticated; create role authenticator; create role service_role;
      create schema auth; create schema crss_access; create schema storage;
      create table profiles(id uuid primary key,aktywne boolean,role text);
      create table auth.users(id uuid primary key, raw_app_meta_data jsonb, banned_until timestamptz);
      create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz,not_after timestamptz,aal text,factor_id uuid);
      create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text);
      create table auth.mfa_amr_claims(session_id uuid,authentication_method text,updated_at timestamptz);
      create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
      create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id','${sid}')$$;
      create table storage.objects(id int);
      insert into storage.objects values(1);
      alter table storage.objects enable row level security;
      create policy fixture on storage.objects for all to authenticated using(true);
      grant usage on schema storage to authenticated; grant select on storage.objects to authenticated;
      insert into profiles values('${user}',true,'owner'),('${other}',true,'accountant');
      insert into auth.users values('${user}','{}',null),('${other}','{}',null);
      insert into auth.sessions values('${sid}','${user}',now(),null,'aal1',null),('${next}','${user}',now(),null,'aal1',null);
      insert into auth.mfa_amr_claims values('${sid}','password',now());
    `);
    const file=readdirSync('supabase/migrations').find(f=>f.endsWith('_crss_daily_totp.sql'));
    const sql=readFileSync('supabase/migrations/'+file,'utf8');
    await db.exec(sql); await db.exec(sql);
    const value=async(q,args)=>(await db.query('select '+q+' as v',args)).rows[0].v;
    const step=(session=sid,hash=null,confirm=false,id=user)=>value('crss_login_step($1,$2,$3,$4)',[id,session,hash,confirm]);
    const files=()=>value('(select count(*)::int from storage.objects)');
    await db.exec('set role authenticated');
    assert.equal(await files(),1);
    await assert.rejects(step(),/permission denied/);
    await db.exec('reset role; set role service_role');
    assert.equal(await step(),'password');
    assert.equal(await step(next),'reauth');
    assert.equal(await step(sid,device,true,other),'blocked');
    await db.exec('reset role; set role authenticated');
    await assert.rejects(value('crss_check_session()'),/authentication required/);
    assert.equal(await files(),0);
    await db.exec(`reset role; update auth.users set raw_app_meta_data='{"crss_password_v3":"new"}';
      insert into auth.mfa_factors values('${factor}','${user}','verified','totp')`);
    assert.equal(await step(sid,device,true),'mfa');
    await db.exec(`update auth.sessions set aal='aal2',factor_id='${factor}' where id='${sid}';
      insert into auth.mfa_amr_claims values('${sid}','totp',now())`);
    assert.equal(await step(sid,device,true),'ok');
    assert.equal(await value("(select valid_until at time zone 'Europe/Warsaw' = ((now() at time zone 'Europe/Warsaw')::date + 1)::timestamp from crss_access.daily_devices)"),true);
    await db.exec('set role authenticated');
    await value('crss_check_session()');
    assert.equal(await files(),1);
    await db.exec('reset role');
    assert.equal(await step(next,'b'.repeat(64)),'mfa');
    assert.equal(await step(next,device),'ok');
    await db.exec('update profiles set aktywne=false');
    assert.equal(await step(),'blocked');
    await db.exec("update profiles set aktywne=true; update crss_access.daily_devices set valid_until=now(); update auth.mfa_amr_claims set updated_at=now()-interval '10 minutes'");
    assert.equal(await step(next,device),'mfa');
    assert.equal(await step(sid,device,true),'mfa');
    await db.exec('set role authenticated');
    assert.equal(await files(),0);
  } finally {await db.close();}
});
