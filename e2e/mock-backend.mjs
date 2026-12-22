import http from 'node:http';
import { randomUUID } from 'node:crypto';

const host='127.0.0.1', port=54329;
export const roles=['owner','manager','accountant','handlowiec','admin'];
const ids=Object.fromEntries(roles.map((role,i)=>[role,`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`]));
const profile=role=>({id:ids[role],role,aktywne:true,full_name:`Test ${role}`,email:`${role}@example.test`});
const date='2026-11-30T12:00:00Z';
let state;
const client=(id,nazwa,status)=>({id,nazwa,nip:'1234567890',status_klienta:status,aktywny:status==='Aktywny',email:'client@example.test',telefon:null,forma_prawna:'JDG',forma_opodatkowania:'Skala podatkowa',obsluga_kadrowa:true,schemat_zus:'Duży ZUS',opiekun_id:ids.accountant,profiles:profile('accountant'),abonament:300,limit_dokumentow:50,kilka_abonamentow:false,abonamenty_progi:[],model_fakturowania:'z_dolu',pierwszy_okres_rozliczeniowy:null,ostatni_okres_rozliczeniowy:null});
function reset() {
  state={ tables:{
    profiles:roles.map(profile),
    klienci:[client('c-active','Test Active Client','Aktywny'),client('c-onboard','Test Onboarding Client','Onboarding'),client('c-former','Test Former Client','Zawieszony')],
    crm_szanse_sprzedazy:[{id:'lead-old',nazwa:'Test Existing Opportunity',status:'otwarta',etap:'nowy_lead',szacowany_mrr:850,created_at:date,updated_at:date}],
    crm_zadania:[],crm_dokumenty:[],
    kadry_a1:[
      {id:'a-active',klient_id:'c-active',data_uzyskania_a1:'2026-09-01',data_konca_a1:'2027-08-31',procent_przychodow_zagranicznych:0,rozliczona_at:null},
      {id:'a-former',klient_id:'c-former',data_uzyskania_a1:'2026-04-01',data_konca_a1:'2027-03-31',procent_przychodow_zagranicznych:0,rozliczona_at:null},
      {id:'a-archive',klient_id:'c-former',data_uzyskania_a1:'2025-01-01',data_konca_a1:'2025-12-31',procent_przychodow_zagranicznych:0,rozliczona_at:'2026-01-01T12:00:00Z'},
    ],
    kadry_a1_przychody_miesieczne:[],kadry_umowy:[],
    procedury_wzory:[{id:'p1',kategoria:'procedura',nazwa:'Test Procedure',nazwa_pliku:'original.pdf',sciezka:'test/original.pdf',rozmiar:10},{id:'p2',kategoria:'wzor',nazwa:'Test Template',nazwa_pliku:'template.pdf',sciezka:'test/template.pdf',rozmiar:10}],
    cso_content_topics:[{id:'topic-1',platform:'facebook',category:'Ceny i koszty',title:'Test Suggested Topic',status:'pomysl',note:'',deleted:false}],
  },files:new Map(),failures:{},unexpected:[] };
}
reset();
function userFor(role) {return {id:ids[role],aud:'authenticated',role:'authenticated',email:`${role}@example.test`,app_metadata:{provider:'email'},user_metadata:{},created_at:date};}
function session(role) {
  const exp=Math.floor(Date.now()/1000)+86400;
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:ids[role],session_id:ids[role],role:'authenticated',aud:'authenticated',exp,iss:`http://${host}:${port}/auth/v1`})}.test-signature`;
  return {access_token:token,token_type:'bearer',expires_in:86400,expires_at:exp,refresh_token:`test-refresh-${role}`,user:userFor(role)};
}
function roleFor(req) {
  try {const sub=JSON.parse(Buffer.from((req.headers.authorization||'').split('.')[1],'base64url').toString()).sub;return roles.find(role=>ids[role]===sub);}catch{return null;}
}
function matches(row,key,value) {
  const [op,...rest]=value.split('.');const target=rest.join('.');const actual=row[key];
  if(op==='eq')return String(actual)===target;
  if(op==='neq')return String(actual)!==target;
  if(op==='in')return target.replace(/^\(|\)$/g,'').split(',').includes(String(actual));
  if(op==='ilike')return String(actual||'').toLowerCase().includes(target.replaceAll('%','').toLowerCase());
  if(op==='is')return target==='null'?actual==null:String(actual)===target;
  if(op==='not')return !matches(row,key,target);
  return true;
}
function filtered(rows,url) {
  return rows.filter(row=>[...url.searchParams].every(([key,value])=>{
    if(['select','order','limit','offset','on_conflict'].includes(key))return true;
    if(key==='or')return value.slice(1,-1).split(',').some(condition=>{const dot=condition.indexOf('.');return matches(row,condition.slice(0,dot),condition.slice(dot+1));});
    return matches(row,key,value);
  }));
}
function json(res,value,status=200,extra={}) {res.writeHead(status,{'content-type':'application/json',...extra});res.end(JSON.stringify(value));}
const server=http.createServer(async(req,res)=>{
  res.setHeader('access-control-allow-origin','http://127.0.0.1:3210');
  res.setHeader('access-control-allow-headers',req.headers['access-control-request-headers']||'*');res.setHeader('access-control-allow-methods','GET,POST,PATCH,DELETE,HEAD,OPTIONS');res.setHeader('access-control-expose-headers','content-range');
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  const url=new URL(req.url,`http://${host}:${port}`);const path=url.pathname;
  let bytes=Buffer.alloc(0);for await(const chunk of req)bytes=Buffer.concat([bytes,chunk]);
  let body={};try{body=JSON.parse(bytes.toString()||'{}');}catch{}
  if(path==='/__test/health'){json(res,{ready:true});return;}
  if(path==='/__test/reset'&&req.method==='POST'){reset();json(res,{ok:true});return;}
  if(path==='/__test/fail'&&req.method==='POST'){state.failures[body.table]=body.count||1;json(res,{ok:true});return;}
  if(path==='/__test/state'){json(res,{tables:state.tables,unexpected:state.unexpected});return;}
  if(path==='/auth/v1/token'){
    const role=roles.find(role=>body.email===`${role}@example.test`)||roles.find(role=>body.refresh_token===`test-refresh-${role}`);
    if(!role||body.password&&body.password!=='TestPassword123!'){json(res,{error:'invalid_grant',error_description:'Invalid login credentials'},400);return;}
    json(res,session(role));return;
  }
  if(path==='/auth/v1/user'){const role=roleFor(req);json(res,role?userFor(role):{message:'No user'},role?200:401);return;}
  if(path==='/auth/v1/logout'){json(res,{});return;}
  if(path.startsWith('/storage/v1/object/')){
    const storagePath=decodeURIComponent(path.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?procedury-wzory\//,''));
    if(req.method==='POST'){state.files.set(storagePath,bytes);json(res,{Key:storagePath});return;}
    if(req.method==='GET'){res.writeHead(200,{'content-type':'application/pdf'});res.end(state.files.get(storagePath)||Buffer.from('%PDF-test-content'));return;}
    if(req.method==='DELETE'){for(const key of body.prefixes||[])state.files.delete(key);json(res,[]);return;}
  }
  if(path==='/rest/v1/rpc/crss_owner_mfa'){
    if(roleFor(req)!=='owner'){json(res,{message:'Forbidden'},403);return;}
    if(body.op==='status'){
      const accounts=Object.fromEntries(roles.map(role=>[ids[role],{
        registered:role==='owner'||(role==='accountant'&&!state.resetDone)?date:null,
        canReset:role==='accountant'&&!state.resetDone,active:true
      }]));
      json(res,{accounts,history:state.resetDone?[{completed_at:date,actor_id:ids.owner,target_id:ids.accountant}]:[]});return;
    }
    if(body.op==='begin'&&body.target===ids.accountant){json(res,{ticket:'fixture'});return;}
    if(body.op==='confirm'&&body.ticket==='fixture'&&body.target===ids.accountant){
      state.resetDone=true;json(res,{reset:true});return;
    }
    json(res,{message:'Forbidden'},403);return;
  }
  if(path==='/rest/v1/rpc/crss_login_step'){json(res,state.step || 'ok');return;}
  if(path==='/__test/step'&&req.method==='POST'){state.step=body.step;json(res,{ok:true});return;}
  if(path.startsWith('/rest/v1/rpc/')){json(res,0);return;}
  if(path.startsWith('/rest/v1/')){
    const table=path.slice('/rest/v1/'.length);const rows=state.tables[table]||[];
    if(state.failures[table]>0){state.failures[table]--;json(res,{message:'Test database failure'},500);return;}
    if(table==='procedury_wzory'&&req.method==='POST'&&roleFor(req)!=='owner'){json(res,{message:'Forbidden'},403);return;}
    let result=filtered(rows,url);
    if(req.method==='POST'){
      const inputs=Array.isArray(body)?body:[body];result=inputs.map(item=>{
        const existing=rows.find(row=>row.id===item.id);
        if(existing){Object.assign(existing,item);return existing;}
        const row={id:randomUUID(),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),...item};rows.unshift(row);return row;
      });state.tables[table]=rows;
    }else if(req.method==='PATCH'){result.forEach(row=>Object.assign(row,body));}
    else if(req.method==='DELETE'){state.tables[table]=rows.filter(row=>!result.includes(row));}
    if(req.method==='HEAD'){res.writeHead(200,{'content-range':`0-0/${result.length}`});res.end();return;}
    if((req.headers.accept||'').includes('vnd.pgrst.object')){json(res,result[0]||null);return;}
    json(res,result);return;
  }
  state.unexpected.push(`${req.method} ${path}`);json(res,{error:'Unmocked endpoint'},501);
});
server.listen(port,host,()=>console.log(`Fictional test backend listening on http://${host}:${port}`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
