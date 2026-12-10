const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { load } = require('./helpers/typescript.cjs');
const permissions = load('src/lib/permissions.ts');
function render(state, moduleName='cfo') {
  const Guard=load('src/components/AccessGuard.tsx',{
    '@/app/design':{colors:{},radius:{}},
    '@/hooks/useCurrentUserRole':{useCurrentUserRole:()=>state},
    '@/lib/permissions':permissions,
  }).default;
  return renderToStaticMarkup(React.createElement(Guard,{moduleName},React.createElement('p',null,'CONFIDENTIAL_CONTENT')));
}
for(const [label,state] of [
  ['role still loading',{role:'owner',userId:'owner',loading:true}],
  ['session lookup failed',{role:'owner',userId:'owner',loading:false,error:'network'}],
  ['no session',{role:null,userId:null,loading:false}],
  ['unauthorized accountant',{role:'accountant',userId:'user',loading:false}],
]) test(`restricted content is never rendered when ${label}`,()=>assert.equal(render(state).includes('CONFIDENTIAL_CONTENT'),false));
test('authorized user can view the protected module',()=>assert.ok(render({role:'owner',userId:'owner',loading:false}).includes('CONFIDENTIAL_CONTENT')));
