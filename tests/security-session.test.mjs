import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';

// No network or real identities. Only the mocked identity provider can
// supply an actor. A session or request check must never load a workspace.
const origin='https://harmonious.example';
const user={id:'11111111-1111-4111-8111-111111111111',email:'reader@example.test',
  email_confirmed_at:'2026-12-01T00:00:00Z',user_metadata:{display_name:'Reader'}};
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://auth.example',SIGNUP_MODE:'invite',
  SUPABASE_PUBLISHABLE_KEY:'mock-public',SUPABASE_SECRET_KEY:'mock-private',BETA_INVITE_EMAILS:user.email};
const session={user,access_token:'mock-access',refresh_token:'mock-refresh',expires_in:7200};
const cookies='__Host-harmonious-access=old-access; __Host-harmonious-refresh=old-refresh';
const calls=[];
let reads=0;
const store={async accountSnapshot(){reads++;throw Error('Unexpected private read');}};
async function request(path,method='GET',{cookie='',config=env,headers={},provider}={}){
  const auth=new AccountAuth(config,async(url,options)=>{
    const route=url.slice(config.SUPABASE_URL.length);
    calls.push(route);
    return provider(route,options);
  });
  const req=new Request(origin+path,{method,headers:{origin,cookie,'content-type':'application/json',...headers},
    body:method==='GET'?undefined:'{}'});
  const response=await handleAccountAPI(req,config,{auth,store});
  assert.equal(response.headers.get('cache-control'),'no-store',path);
  const body=await response.json();
  for(const marker of [user.email,env.SUPABASE_SECRET_KEY,session.access_token,session.refresh_token,
    'old-access','old-refresh','provider-details'])assert(!JSON.stringify(body).includes(marker),path);
  return {status:response.status,body,set:response.headers.getSetCookie()};
}

// Every family of protected routes requires a current session. Same-origin
// write checks run before either the Auth or storage client is consulted.
const writes=['/api/comparisons','/api/maps/delete','/api/admin/test-accounts','/api/admin/test-accounts/reset',
  ...['open','mute','read'].map(name=>'/api/activity/'+name),
  ...['grant','revoke','draft','record','approve','decline','withdraw','comparison'].map(name=>'/api/facilitation/'+name)];
for(const path of ['/api/workspace','/api/facilitation','/api/admin/test-accounts','/api/activity']){
  assert.equal((await request(path)).status,401,path);
}
const publicWrites=['/api/auth/code','/api/auth/verify','/api/auth/test-login','/api/auth/logout'];
for(const path of [...writes,'/api/workspace',...publicWrites]){
  const method=path==='/api/workspace'?'PUT':'POST';
  if(!publicWrites.includes(path))assert.equal((await request(path,method)).status,401,path);
  for(const [headers,status] of [[{origin:'https://other.example'},403],[{'content-type':'text/plain'},415]]){
    assert.equal((await request(path,method,{cookie:cookies,headers})).status,status,path);
  }
}
assert.deepEqual(calls,[]);
const providerError=status=>Response.json({message:'provider-details'},{status});
const refreshed=(route)=>route==='/auth/v1/user'?providerError(401):Response.json(session);
const refreshedSession=await request('/api/session','GET',{cookie:cookies,provider:refreshed});
assert.equal(refreshedSession.status,200);
assert.deepEqual(refreshedSession.body.actor,{id:user.id,name:'Reader'});
assert.deepEqual(calls.splice(0),['/auth/v1/user','/auth/v1/token?grant_type=refresh_token']);
function checkCookies(set,expired){
  assert.equal(set.length,2);
  for(const [i,name] of ['access','refresh'].entries()){
    const parts=set[i].split('; ');
    assert.equal(parts[0],'__Host-harmonious-'+name+'='+(expired?'':'mock-'+name));
    for(const flag of ['Path=/','HttpOnly','Secure','SameSite=Lax','Max-Age='+(expired?0:i?2592000:3600)]){
      assert(parts.includes(flag),flag);
    }
    assert(!parts.some(flag=>/^domain=/i.test(flag)));
  }
}
checkCookies(refreshedSession.set,false);

// Removing an invitation takes effect on the next read, including refresh.
for(const provider of [()=>Response.json(user),refreshed]){
  const denied=await request('/api/workspace','GET',{provider,cookie:cookies,
    config:{...env,BETA_INVITE_EMAILS:'other@example.test'}});
  assert.equal(denied.status,403);
  assert.deepEqual(denied.set,[]);
}
const expired=await request('/api/workspace','GET',{cookie:cookies,provider:()=>providerError(401)});
assert.equal(expired.status,401);
checkCookies(expired.set,true);
for(const provider of [()=>providerError(503),route=>providerError(route.endsWith('/user')?401:429),
  ()=>{throw Error('provider-details');}]){
  const unavailable=await request('/api/workspace','GET',{cookie:cookies,provider});
  assert.equal(unavailable.status,503);
  assert.deepEqual(unavailable.set,[]);
}
calls.length=0;
const logout=await request('/api/auth/logout','POST',{cookie:cookies,provider:()=>Response.json({})});
assert.deepEqual(calls,['/auth/v1/logout?scope=local']);
assert.deepEqual(logout.body,{signedIn:false});
checkCookies(logout.set,true);
assert.equal(reads,0);
console.log('Session renewal, expiry, invitation withdrawal, logout, protected routes and private response checks passed.');
