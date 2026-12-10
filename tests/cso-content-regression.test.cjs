const { test } = require('node:test');
const assert = require('node:assert/strict');
const { declarations } = require('./helpers/typescript.cjs');
const { mergeSavedTopics } = declarations('src/app/cso/page.tsx', ['mergeSavedTopics']);
test('deleted built-in and custom topics remain deleted after local cache reload', () => {
  const initial=[{id:'built-in',title:'Suggested'},{id:'keep',title:'Keep'}];
  const saved=[{id:'built-in',deleted:true},{id:'custom',deleted:true,title:'Custom'}];
  const merged=mergeSavedTopics(initial,saved);
  const reloaded=mergeSavedTopics(initial,JSON.parse(JSON.stringify(merged)));
  assert.deepEqual(Array.from(reloaded.filter(t=>!t.deleted),t=>t.id),['keep']);
});
test('saved topic edits and custom topics survive merge with suggestions', () => {
  const result=mergeSavedTopics([{id:'a',title:'Old'}],[{id:'a',title:'Edited',status:'opublikowane',note:'Note'},{id:'custom',title:'Mine'}]);
  assert.equal(result.find(t=>t.id==='a').title,'Edited');
  assert.equal(result.find(t=>t.id==='a').note,'Note');
  assert.equal(result.find(t=>t.id==='a').status,'opublikowane');
  assert.equal(result.find(t=>t.id==='custom').title,'Mine');
});
function fixture({ confirmed=true, error=null, ready=true, busy=null }={}) {
  let state=[{id:'a',title:'Delete me'},{id:'b',title:'Keep'}];
  let dialog='a'; const saves=[],pending=[],alerts=[];
  const { removeTopic }=declarations('src/app/cso/page.tsx',['removeTopic'],{
    isReady:ready,deletingTopicId:busy,platform:'facebook',facebookTopics:{a:true},blogTopics:{a:false},
    window:{confirm:()=>confirmed},alert:message=>alerts.push(message),
    persistTopic:async(...args)=>{saves.push(args);return {error};},
    setDeletingTopicId:value=>pending.push(value),
    setTopics:update=>{state=update(state);},setNoteTopicId:update=>{dialog=update(dialog);},
  });
  return {run:()=>removeTopic(state[0]),get state(){return state;},get dialog(){return dialog;},saves,pending,alerts};
}
test('confirmed topic deletion saves first, then hides only that topic and closes its notes',async()=>{
  const f=fixture();await f.run();
  assert.equal(f.saves[0][0].deleted,true);assert.equal(f.saves[0][1],true);assert.equal(f.saves[0][3],'facebook');
  assert.equal(f.state[0].deleted,true);assert.equal(f.state[1].deleted,undefined);
  assert.equal(f.dialog,null);assert.equal(f.pending.at(-1),null);
});
for(const options of [{confirmed:false},{ready:false},{busy:'other'}]) test(`topic deletion cannot proceed: ${JSON.stringify(options)}`,async()=>{
  const f=fixture(options);await f.run();assert.equal(f.saves.length,0);assert.equal(f.state[0].deleted,undefined);
});
test('database deletion failure preserves topic and open note, and releases the pending state',async()=>{
  const f=fixture({error:{message:'unavailable'}});await f.run();
  assert.equal(f.state[0].deleted,undefined);assert.equal(f.dialog,'a');assert.equal(f.alerts.length,1);assert.equal(f.pending.at(-1),null);
});
