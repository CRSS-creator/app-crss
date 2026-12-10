// Only loopback traffic is permitted while running the production Next.js server under Playwright.
const allowed=new Set(['127.0.0.1','localhost','::1','[::1]']);
function check(target){
  if(typeof target==='string'&&(target.startsWith('http:')||target.startsWith('https:')))target=new URL(target);
  if(target&&typeof target==='object'){
    const host=target.hostname||target.host;
    if(host&&!allowed.has(String(host).replace(/:\d+$/,'')))throw Error('Browser tests blocked outgoing server request to '+host);
  }
}
const originalFetch=globalThis.fetch;
globalThis.fetch=(input,init)=>{check(typeof input==='string'||input instanceof URL?input:input.url);return originalFetch(input,init);};
for(const moduleName of ['node:http','node:https']){
  const module=require(moduleName);
  for(const name of ['request','get']){
    const original=module[name];module[name]=function(...args){check(args[0]);return original.apply(this,args);};
  }
}
for(const name of ['node:net','node:tls']){
  const module=require(name);
  for(const method of ['connect','createConnection'])if(typeof module[method]==='function'){
    const original=module[method];module[method]=function(...args){
      if(typeof args[0]==='number')check({host:typeof args[1]==='string'?args[1]:'localhost'});
      else check(args[0]);
      return original.apply(this,args);
    };
  }
}
