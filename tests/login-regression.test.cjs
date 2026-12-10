const { test } = require('node:test');
const assert = require('node:assert/strict');
const { declarations } = require('./helpers/typescript.cjs');
function fixture({ error=null, metadata={}, resetEmail='test@example.test' }={}) {
  const credentials=[],errors=[],resetErrors=[],messages=[],loading=[],requests=[];
  const window={location:{href:'/login'}};
  const api=declarations('src/app/login/page.tsx',['handleLogin','handlePasswordReset'],{
    email:'test@example.test',password:'test-password',resetEmail,
    supabase:{auth:{signInWithPassword:async body=>{credentials.push(body);return {data:{user:{id:'user',app_metadata:metadata}},error};}}},
    window,getUserLandingPage:()=>'/dashboard',setError:value=>errors.push(value),
    setResetError:value=>resetErrors.push(value),setResetMessage:value=>messages.push(value),setResetLoading:value=>loading.push(value),
    fetch:async(url,options)=>{requests.push([url,options]);return {ok:true,json:async()=>({message:'If the account exists, an email was sent.'})};},
  });
  return {api,window,credentials,errors,resetErrors,messages,loading,requests};
}
test('successful login forwards credentials to authentication and opens the landing page',async()=>{
  const f=fixture();await f.api.handleLogin({preventDefault(){}});
  assert.equal(f.credentials[0].email,'test@example.test');assert.equal(f.window.location.href,'/dashboard');
});
test('invalid login displays an error without navigating',async()=>{
  const f=fixture({error:{message:'invalid'}});await f.api.handleLogin({preventDefault(){}});
  assert.equal(f.window.location.href,'/login');assert.ok(f.errors.at(-1));
});
test('temporary password requires a password change before opening the app',async()=>{
  const f=fixture({metadata:{must_change_password:true}});await f.api.handleLogin({preventDefault(){}});
  assert.equal(f.window.location.href,'/zmiana-hasla');
});
test('password reset uses the application endpoint and releases loading state',async()=>{
  const f=fixture();await f.api.handlePasswordReset({preventDefault(){}});
  assert.equal(f.requests[0][0],'/api/auth/forgot-password');
  assert.equal(JSON.parse(f.requests[0][1].body).email,'test@example.test');
  assert.equal(f.loading.at(-1),false);assert.ok(f.messages.at(-1));
});
