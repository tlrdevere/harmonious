import assert from 'node:assert/strict';
import {AccountAuth,accountConfiguration} from '../worker/account-auth.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountChallenge} from '../dist/account-challenge.mjs';
import {SupabaseStore} from '../worker/supabase-store.mjs';
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'publishable-test',SUPABASE_SECRET_KEY:'sb_secret_test',SIGNUP_MODE:'public'};
assert(accountConfiguration(env));
for(const changes of [{SUPABASE_SECRET_KEY:''},{SIGNUP_MODE:'typo'},{SIGNUP_MODE:'invite'},{SIGNUP_MODE:''}])assert(!accountConfiguration({...env,...changes}));
let calls=[],providerError=null;
const user={id:'new-person',email:'new@example.test',email_confirmed_at:'2026-09-09',user_metadata:{display_name:'New person'}};
const auth=new AccountAuth(env,async(url,options)=>{const body=typeof options.body==='string'&&options.headers?.['content-type']==='application/json'?JSON.parse(options.body||'{}'):options.body;calls.push({url,body});if(url.includes('siteverify'))return Response.json({success:String(options.body).includes('valid-token')||String(options.body).includes('fresh-token'),hostname:'harmonious.example',action:'signup'});if(providerError)return Response.json(providerError,{status:providerError.status||400});return Response.json(url.endsWith('/verify')?{user,access_token:'access',refresh_token:'refresh'}:{});});
const sent=await auth.requestCode({intent:'signup',email:' NEW@example.test ',name:' New person '});
assert.equal(calls.length,1,'Public signup sends the code request');
assert(calls.at(-1).url.endsWith('/otp'));assert.deepEqual(calls.at(-1).body,{email:user.email,create_user:true,data:{display_name:'New person'}});
await auth.requestCode({intent:'signin',email:user.email,name:'Must never rename'});assert.deepEqual(calls.at(-1).body,{email:user.email,create_user:false},'Sign-in ignores supplied metadata');
for(const intent of [undefined,null,'','login','SIGNUP',{}]){const count=calls.length;await assert.rejects(()=>auth.requestCode({intent,email:user.email,name:'Name'}),/Refresh Harmonious/);assert.equal(calls.length,count);}
for(const name of [undefined,'','   ','x'.repeat(101),{}])await assert.rejects(()=>auth.requestCode({intent:'signup',email:user.email,name}),/display name/);
for(const email of ['',null,'invalid','a'.repeat(250)+'@example.test'])await assert.rejects(()=>auth.requestCode({intent:'signin',email}),/email address/);
providerError={status:422,code:'otp_disabled'};const count=calls.length,unknown=await auth.requestCode({intent:'signin',email:'unknown@example.test'});assert.deepEqual(unknown,sent,'Unknown accounts receive the same acknowledgement');assert.equal(calls.length,count+1,'No signup fallback');assert.deepEqual(calls.at(-1).body,{email:'unknown@example.test',create_user:false});
await assert.rejects(()=>auth.requestCode({intent:'signup',email:user.email,name:'Name'}),e=>e.status===503,'Signup must not mask OTP-disabled errors');
for(const error of [{status:500,code:'otp_disabled'},{status:422,code:'email_provider_disabled'},{status:400,code:'validation_failed'},{status:503}]){providerError=error;await assert.rejects(()=>auth.requestCode({intent:'signin',email:user.email}),e=>e.status===503);}
providerError={status:429};await assert.rejects(()=>auth.requestCode({intent:'signin',email:user.email}),e=>e.status===429);
providerError={status:400,error_code:'captcha_failed'};await assert.rejects(()=>auth.requestCode({intent:'signup',email:user.email,name:'Name'}),e=>e.status===400&&/security check/.test(e.message));
providerError={status:503};await assert.rejects(()=>auth.verifyCode({email:user.email,code:'123456'}),e=>e.status===503&&/temporarily unavailable/.test(e.message));
providerError=null;assert.equal((await auth.verifyCode({email:user.email,code:'123456'})).actor.id,user.id);
// Test delivery and verification through the Worker. No address, OTP, token,
// or untrusted provider diagnostics may reach either error response.
const code='938217';
async function attempt(path,provider){
  const input=path==='verify'?{email:user.email,code}:{intent:'signin',email:user.email};
  const request=new Request(env.APP_ORIGIN+'/api/auth/'+path,{
    method:'POST',headers:{origin:env.APP_ORIGIN,'content-type':'application/json'},body:JSON.stringify(input)
  });
  const response=await handleAccountAPI(request,env,{auth:new AccountAuth(env,provider)});
  const text=await response.text();
  for(const marker of [user.email,code,'provider-detail','private-token'])assert(!text.includes(marker));
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(response.headers.getSetCookie(),[]);
  return {status:response.status,wait:response.headers.get('retry-after'),body:JSON.parse(text)};
}
for(const path of ['code','verify']){
  for(const [hint,expected] of [[null,60],['43',43],['0',1],['7200',3600],['-5',60],['2.5',60],['provider-detail',60]]){
    const provider=()=>Response.json({message:'provider-detail'},{status:429,headers:hint?{'Retry-After':hint}:{}});
    const limited=await attempt(path,provider);
    assert.equal(limited.status,429);assert.equal(limited.wait,String(expected));
    assert.equal(limited.body.retryAfterSeconds,expected);
    assert.match(limited.body.error,/Please wait/);
  }
  const retryDate=new Date(Date.now()+90000).toUTCString();
  const timed=await attempt(path,()=>new Response(null,{status:429,headers:{'Retry-After':retryDate}}));
  assert.equal(timed.status,429);assert(timed.body.retryAfterSeconds>=85&&timed.body.retryAfterSeconds<=90);
  const unavailable=await attempt(path,()=>{throw Error('provider-detail');});
  assert.equal(unavailable.status,503);assert.equal(unavailable.wait,null);
  assert.equal(unavailable.body.retryAfterSeconds,undefined);
}
for(const [payload,status] of [
  [{user,access_token:'private-token'},503],
  [{user:{...user,email:'another@example.test'},access_token:'private-token',refresh_token:'private-token'},403]
]){
  assert.equal((await attempt('verify',()=>Response.json(payload))).status,status);
}
assert.throws(()=>auth.actor({...user,email_confirmed_at:null}),e=>e.status===403);
const res=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/session'),env,{auth:{identify:async()=>({actor:null,cookies:[]})}});
const session=await res.json();assert.equal(session.signup.mode,'public');assert(!JSON.stringify(session).includes('sb_secret_test'));
let callbacks,resets=0;globalThis.window={turnstile:{render:(element,options)=>{callbacks=options;return 'widget';},reset:()=>{resets++;}}};
const challenge=new AccountChallenge({},()=>{});await challenge.mount({siteKey:'site-test',action:'signup'});callbacks.callback('token');assert.equal(challenge.token,'token');callbacks['expired-callback']();assert.equal(challenge.token,'');callbacks.callback('token2');challenge.reset();assert.equal(challenge.token,'');assert.equal(resets,1);callbacks['error-callback']();assert.equal(challenge.token,'');
console.log('Explicit sign-in/signup, no registration fallback, generic unknown-account responses, bounded delays, private errors, session validation and dormant challenge component passed.');
const originalFetch=globalThis.fetch;
try{
  globalThis.fetch=function(){assert(this===undefined||this===globalThis,'Runtime fetch must not receive a class instance as its receiver');return Promise.resolve(Response.json({records:[],revision:1,next:null}));};
  await new AccountAuth(env).call('user');
  await new SupabaseStore(env).accountSnapshot(user.id);
}finally{globalThis.fetch=originalFetch;}
