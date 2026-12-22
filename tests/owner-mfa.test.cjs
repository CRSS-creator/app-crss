const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,readdirSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {load}=require('./helpers/typescript.cjs');

const actor='11111111-1111-4111-8111-111111111111', employee='22222222-2222-4222-8222-222222222222';
const sid='33333333-3333-4333-8333-333333333333', other='44444444-4444-4444-8444-444444444444';
const factor='55555555-5555-4555-8555-555555555555', phone='66666666-6666-4666-8666-666666666666';

test('administrators cannot confer owner privileges or modify an owner profile', async()=>{
  const admin={auth:{getUser:async()=>({data:{user:{id:employee}}}),admin:{getUserById:async()=>({data:{user:{id:actor}}})}},
    from:()=>({select(){return this;},eq(_,id){this.id=id;return this;},
      single(){return {data:{role:this.id===employee?'admin':'owner',aktywne:true}};}})};
  const route=load('src/app/api/admin/users/route.ts',{
    'next/server':{NextResponse:Response},'@supabase/supabase-js':{createClient:()=>admin},
    '@/lib/passwordLinks':{linkWebhook:()=>true}
  },{process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'fake'}}});
  const request=(userId,role)=>({headers:new Headers({authorization:'Bearer fixture'}),
    json:async()=>({action:'update_profile',email:'x@example.test',fullName:'Test',role,userId})});
  assert.equal((await route.POST(request(employee,'owner'))).status,403);
  assert.equal((await route.PATCH(request(employee,'owner'))).status,403);
  assert.equal((await route.PATCH(request(actor,'accountant'))).status,403);
});

test('owner reset requires a fresh proof and same target, is atomic, revokes access and preserves the password',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated; create role authenticator; create role service_role;
      create schema auth; create schema storage; create table storage.objects(id int);
      create table profiles(id uuid primary key,aktywne boolean,role text,email text);
      create table auth.users(id uuid primary key,raw_app_meta_data jsonb,banned_until timestamptz,updated_at timestamptz,email text, password_marker text);
      create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz,not_after timestamptz,aal text,factor_id uuid);
      create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text,created_at timestamptz default now());
      create table auth.mfa_amr_claims(session_id uuid references auth.sessions on delete cascade,authentication_method text,updated_at timestamptz);
      create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
      create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id','${sid}')$$;
      insert into profiles values('${actor}',true,'owner','a@example.test'),('${employee}',true,'accountant','e@example.test');
      insert into auth.users select id,'{"crss_password_v3":"test"}',null,now(),email,'unchanged' from profiles;
      insert into auth.sessions values('${sid}','${actor}',now(),null,'aal2','${factor}'),('${other}','${employee}',now(),null,'aal2','${phone}');
      insert into auth.mfa_factors(id,user_id,status,factor_type) values ('${factor}','${actor}','verified','totp'),('${phone}','${employee}','verified','totp');
      insert into auth.mfa_amr_claims values('${sid}','totp',now()),('${other}','totp',now());
    `);
    for (const suffix of ['_crss_password_links.sql','_crss_daily_totp.sql','_crss_owner_mfa_reset.sql']){
      const file=readdirSync('supabase/migrations').find(f=>f.endsWith(suffix));
      const sql=readFileSync('supabase/migrations/'+file,'utf8');
      await db.exec(sql); await db.exec(sql);
    }
    const value=async(sql,args)=>(await db.query('select '+sql+' as v',args)).rows[0].v;
    const run=(op,target=employee,ticket=null)=>value('crss_owner_mfa($1,$2,$3)',[op,target,ticket]);
    const fresh=()=>db.exec(`reset role; update auth.mfa_amr_claims set updated_at=clock_timestamp() where session_id='${sid}';set role authenticated`);
    await db.exec("set role anon");
    await assert.rejects(run('status'),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await assert.rejects(run('status'),/Owner verification/);
    await db.exec('reset role');
    assert.equal(await value("crss_login_step($1,$2,repeat('a',64),true)",[actor,sid]),'ok');
    assert.equal(await value("crss_login_step($1,$2,repeat('b',64),true)",[employee,other]),'ok');
    await db.exec(`insert into crss_access.password_links(digest,user_id,email,expires_at) values(repeat('c',64),'${employee}','e@example.test',now()+interval '30 min');
      update profiles set role='admin' where id='${actor}'; set role authenticated`);
    await assert.rejects(run('status'),/Owner verification/);
    await assert.rejects(run('begin'),/Owner verification/);
    await db.exec(`reset role;update profiles set role='owner' where id='${actor}';set role authenticated`);
    const status=await run('status');
    assert.equal(status.accounts[actor].canReset,false);
    assert.equal(status.accounts[employee].canReset,true);
    await assert.rejects(run('begin',actor));
    const first=await run('begin');
    await assert.rejects(run('confirm',employee,first.ticket),/Fresh TOTP/);
    await db.exec("reset role;update crss_access.mfa_reset_requests set requested_at=now()-interval '3 minutes';set role authenticated");
    await assert.rejects(run('confirm',employee,first.ticket),/New request/);
    const second=await run('begin');
    await fresh();
    await assert.rejects(run('confirm',actor,second.ticket));
    await assert.rejects(run('confirm',employee,first.ticket));
    await db.exec(`reset role;create function refuse_test_delete() returns trigger language plpgsql as $$begin raise exception 'rollback fixture'; end$$;
      create trigger test_rollback before delete on auth.mfa_factors for each row execute function refuse_test_delete();set role authenticated`);
    await assert.rejects(run('confirm',employee,second.ticket),/rollback fixture/);
    await db.exec('reset role;drop trigger test_rollback on auth.mfa_factors');
    assert.equal(await value('crss_access.allowed($1,$2)',[employee,other]),true);
    await db.exec('set role authenticated');
    assert.equal((await run('status')).history.length,0);
    assert.equal((await run('confirm',employee,second.ticket)).reset,true);
    await assert.rejects(run('confirm',employee,second.ticket));
    const after=await run('status');
    assert.equal(after.accounts[employee].registered,null);
    assert.equal(after.history.length,1);
    assert.equal(after.history[0].actor_id,actor);
    assert.equal(after.history[0].target_id,employee);
    await db.exec('reset role');
    assert.equal(await value('crss_access.allowed($1,$2)',[actor,sid]),true);
    assert.equal(await value('crss_access.allowed($1,$2)',[employee,other]),false);
    assert.equal(await value('(select spent from crss_access.password_links)'),true);
    assert.equal(await value('(select password_marker from auth.users where id=$1)',[employee]),'unchanged');
    assert.equal(await value('(select count(*)::int from auth.sessions where user_id=$1)',[employee]),0);
    assert.equal(await value('(select count(*)::int from crss_access.daily_devices where user_id=$1)',[employee]),0);
    await db.exec(`insert into auth.sessions values('${other}','${employee}',now(),null,'aal1',null)`);
    assert.equal(await value("crss_login_step($1,$2,repeat('b',64),false)",[employee,other]),'mfa');
  } finally {await db.close();}
});
