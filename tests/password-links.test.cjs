const {test} = require('node:test');
const assert = require('node:assert/strict');
const {PGlite} = require('@electric-sql/pglite');
const {readFileSync, readdirSync} = require('node:fs');
const {load} = require('./helpers/typescript.cjs');
const id = '00000000-0000-4000-8000-000000000001';
const email = 'contact@example.test';

function fixture(status = 'issued') {
  const messages = [], calls = [], updates = [], created = [], jobs = [];
  const profile = { id, email, aktywne:true, full_name:'A <B>', role:'owner' };
  const globals = {
    Buffer, AbortSignal, TextEncoder,
    process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.test', SUPABASE_SERVICE_ROLE_KEY:'fake',
      N8N_USER_TEMP_PASSWORD_WEBHOOK_URL:'https://example.test/webhook/mail'}},
    fetch:async (_, options) => { messages.push(JSON.parse(options.body)); return {ok:status!=='mail-failure'}; }
  };
  const links = load('src/lib/passwordLinks.ts',{},globals);
  const admin = {
    auth:{
      getUser:async()=>({data:{user:{id}}}),
      admin:{
        getUserById:async()=>({data:{user:{email,email_confirmed_at:'confirmed'}}}),
        createUser:async data=>{created.push(data);return {data:{user:{id}}};},
        updateUserById:async (...args)=>{updates.push(args);return {error:null};},
      }
    },
    from:()=>({select(){return this;},upsert(){return this;},eq(){return this;},
      single:async()=>({data:profile}),maybeSingle:async()=>({data:status==='missing'?null:profile})}),
    rpc:async (name, args)=>{
      calls.push({name,args});
      if(name==='crss_issue_password_link') return {data:status==='mail-failure'?'issued':status};
      assert.equal(name,'crss_consume_password_link');
      return {data:status==='issued'?id:null};
    }
  };
  function route(path) {
    return load('src/app/api/'+path+'/route.ts',{
      'next/server':{NextResponse:Response,after:job=>jobs.push(job)},
      '@supabase/supabase-js':{createClient:()=>admin},'@/lib/passwordLinks':links,
      '@/lib/passwordPolicy':load('src/lib/passwordPolicy.ts', {}, {TextEncoder})
    },globals);
  }
  return {messages,calls,updates,created,jobs,links,route};
}
const request = data => ({json:async()=>data,headers:new Headers({authorization:'Bearer fixture'})});

test('invitation and admin reset send branded links only, never a password or a token in the response',async()=>{
  for(const invite of [true,false]){
    const f=fixture();
    const res=await f.route('admin/users')[invite?'POST':'PATCH'](request({fullName:'Test',email,userId:id,password:'ignored-value'}));
    assert.equal(res.status,200);
    const result=await res.json();
    assert.equal(result.linkSent,true);
    assert.equal(f.updates.length,0);
    if(invite) {
      assert.equal(f.created[0].email_confirm,false);
      assert.ok(!('password' in f.created[0]));
    }
    const mail=f.messages[0];
    assert.equal(mail.recipientEmail,email);
    assert.equal(mail.template.signatureSource,'app_html_template');
    assert.match(mail.html,/logo-crss-mail.png/);
    assert.match(mail.html,/A &lt;B&gt;/);
    assert.match(mail.html,invite?/24 godziny/:/30 minut/);
    const token=mail.html.match(/https:\/\/app\.crss\.com\.pl\/ustaw-haslo#token=([a-f0-9]{64})"/)[1];
    assert.equal(f.calls[0].args.p_digest,f.links.linkDigest(token));
    assert.equal(f.calls[0].args.p_invite,invite);
    assert.ok(!JSON.stringify(result).includes(token));
    assert.doesNotMatch(JSON.stringify({mail,result}),/temporaryPassword|ignored-value|hasło tymczasowe/i);
  }
});

test('forgot password gives identical responses for missing, throttled, failed and successful deliveries',async()=>{
  let publicBody;
  for(const status of ['issued','limited','missing','mail-failure']){
    const f=fixture(status);
    const r=await f.route('auth/forgot-password').POST(request({email}));
    assert.equal(r.status,200);
    const body=await r.text();
    publicBody??=body;
    assert.equal(body,publicBody);
    assert.equal(f.messages.length,0);
    await f.jobs[0]();
    assert.equal(f.messages.length,['issued','mail-failure'].includes(status)?1:0);
    assert.equal(f.updates.length,0);
  }
});

test('new password requires valid proof and at least 12 characters before consuming the link',async()=>{
  const token='a'.repeat(64), password='new-password-1';
  const f=fixture(), post=f.route('auth/set-password').POST;
  assert.equal((await post(request({token,password:'short'}))).status,400);
  assert.equal((await post(request({token:'bad',password}))).status,400);
  assert.equal((await post(request({token,password:'spaces forbidden'}))).status,400);
  assert.equal(f.calls.length,0);
  const invalid=fixture('expired');
  assert.equal((await invalid.route('auth/set-password').POST(request({token,password}))).status,400);
  assert.equal(invalid.updates.length,0);
  assert.equal((await post(request({token,password}))).status,200);
  assert.equal(f.updates[0][0],id);
  assert.equal(f.updates[0][1].password,password);
  assert.equal(f.updates[0][1].email_confirm,true);
  assert.equal(f.updates[0][1].app_metadata.must_change_password,false);
  assert.equal(f.messages.length,0);
});

test('SQL enforces role, expiry, email binding, active account, single redemption and rolling limit',async()=>{
  const db=new PGlite();
  try{
    const file=readdirSync('supabase/migrations').find(s=>s.endsWith('_crss_password_links.sql'));
    const sql=readFileSync('supabase/migrations/'+file,'utf8');
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key,email text,banned_until timestamptz,updated_at timestamptz);
      create table profiles(id uuid primary key,email text,aktywne boolean);
      insert into auth.users values ('${id}','${email}',null,now());
      insert into profiles values ('${id}','${email}',true);`);
    await db.exec(sql); await db.exec(sql);
    const value=async(query,args)=>(await db.query('select '+query+' as result',args)).rows[0].result;
    const issue=(ch,invite=false)=>value('crss_issue_password_link($1,$2,$3,$4)',[id,email,ch.repeat(64),invite]);
    const consume=ch=>value('crss_consume_password_link($1)',[ch.repeat(64)]);
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      await assert.rejects(issue('a'),/permission denied/);
      await assert.rejects(consume('a'),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal(await issue('a',true),'issued');
    assert.equal(await issue('b'),'issued');
    await db.exec('reset role');
    assert.equal(await value("(select count(*)::int from crss_access.password_links where expires_at-issued_at=interval '24 hours')"),1);
    assert.equal(await value("(select count(*)::int from crss_access.password_links where expires_at-issued_at=interval '30 minutes')"),1);
    await db.exec("update crss_access.password_links set expires_at=now() where digest like 'b%'");
    assert.equal(await consume('b'),null);
    await db.exec("update profiles set aktywne=false");
    assert.equal(await consume('a'),null);
    assert.equal(await issue('c'),'unavailable');
    await db.exec("update profiles set aktywne=true; update auth.users set email='new@example.test'");
    assert.equal(await consume('a'),null);
    await db.exec("update auth.users set email='"+email+"'; set role service_role");
    assert.equal(await issue('c'),'issued');
    assert.equal(await consume('a'),id);
    assert.equal(await consume('a'),null);
    assert.equal(await consume('c'),null);
    assert.equal(await issue('d'),'limited');
    await db.exec("reset role; update crss_access.password_links set issued_at=now()-interval '61 minutes'");
    assert.equal(await issue('d'),'issued');
    await db.exec("update auth.users set updated_at=updated_at+interval '1 minute'");
    assert.equal(await consume('d'),null);
  } finally {await db.close();}
});
