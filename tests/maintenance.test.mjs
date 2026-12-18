// Offline experiment only. Build the candidate in memory and intercept every
// provider request. No live bindings, mail, database, edge rule or scheduler.
import assert from 'node:assert/strict';
import {cloudflareBundle} from '../scripts/build-cloudflare.mjs';
import {maintenanceResponse} from '../scripts/maintenance-fixture.mjs';
import {accountKey} from '../dist/account-model.mjs';
import {alice,bob,memoryStore} from './accounts.test.mjs';

const origin='https://app.example.invalid';
const origins=[origin,'https://www.app.example.invalid','https://worker.example.invalid','https://preview.worker.example.invalid'];
const users=[alice,bob].map(({id,name})=>({id,email:name.toLowerCase()+'@example.invalid',
  email_confirmed_at:'2026-01-01T00:00:00Z',user_metadata:{display_name:name}}));
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://provider.example.invalid',
  SUPABASE_PUBLISHABLE_KEY:'fictional-public',SUPABASE_SECRET_KEY:'fictional-private',
  BETA_INVITE_EMAILS:users.map(user=>user.email).join(',')};
const store=memoryStore(),calls=[];
const saving=Promise.withResolvers(),release=Promise.withResolvers();
let hold=false;
async function provider(input,options){
  const request=new Request(input,options),url=new URL(request.url);
  assert.equal(url.origin,env.SUPABASE_URL);
  calls.push(url.pathname+url.search);
  if(url.pathname==='/auth/v1/user'){
    const user=users.find(u=>request.headers.get('authorization')==='Bearer '+u.id);
    return user?Response.json(user):Response.json({},{status:401});
  }
  const body=await request.json();
  switch(url.pathname){
    case '/auth/v1/otp':
      assert.equal(body.create_user,false);
      return Response.json({});
    case '/auth/v1/verify':
    case '/auth/v1/token':
      return Response.json({user:users[0],access_token:alice.id,refresh_token:'renewed'});
    case '/rest/v1/rpc/harmonious_account_snapshot':
      return Response.json({...await store.snapshot(),next:null});
    case '/rest/v1/rpc/harmonious_commit':
    case '/rest/v1/rpc/harmonious_commit_independent':
      if(hold){saving.resolve();await release.promise;}
      return Response.json(await store.commit(body.p_actor,body.p_generation,body.p_changes));
    default:assert.fail('Unexpected provider request');
  }
}

const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(await cloudflareBundle()).toString('base64'));
const access=actor=>'__Host-harmonious-access='+actor.id;
const refresh='__Host-harmonious-refresh=expired-session';
const signin={intent:'signin',email:users[0].email},verify={email:users[0].email,code:'123456'};
function api(path,{method='GET',site=origin,cookie=access(alice),body}={}){
  return new Request(site+'/api/'+path,{method,headers:{origin:site,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
}

// This gate is outside the Worker. No hostname, method or route exceptions.
const active=new Set();
let paused=false,drained=false;
async function edge(request){
  if(paused&&new URL(request.url).pathname.startsWith('/api/'))return maintenanceResponse(request);
  const operation=worker.fetch(request,env);
  active.add(operation);
  try{return await operation;}finally{active.delete(operation);}
}
async function pause(){
  paused=true;
  drained=false;
  const results=await Promise.allSettled(active);
  drained=results.every(result=>result.status==='fulfilled'&&result.value.ok);
}

// Independent fictional writers bypass the edge. Neither stop is inferred
// from successful HTTP probes. The hosted controls remain untested.
const outside={providerAuthStopped:false,outsideJobsStopped:false};
async function outsideWrites(name){
  if(!outside.providerAuthStopped)users[1].user_metadata.display_name=name;
  if(!outside.outsideJobsStopped){
    const {revision,records}=await store.snapshot();
    const profile=records.find(r=>r.kind==='profile'&&r.id===alice.id);
    await store.commit(alice.id,revision,[{kind:'profile',id:alice.id,
      expectedRevision:profile.revision,value:{...profile.value,name}}]);
  }
}
const checks=['providerAuthStopped','outsideJobsStopped','recoveryConfirmed','alertReceived','dataChecked','accessChecked'];
function reopen(evidence){
  assert.equal(active.size,0,'Requests still in flight');
  assert(drained,'In-flight request failed');
  for(const check of checks)if(evidence[check]!==true)throw Error(check);
  paused=false;
}
async function blocked(request){
  const response=await edge(request);
  assert.equal(response.status,503);
  assert.equal(response.headers.get('retry-after'),'60');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert(!response.headers.has('set-cookie'));
  if(request.method==='HEAD')assert.equal(response.body,null);
  else assert.match((await response.json()).error,/maintenance.*retry/i);
}
async function ok(request){
  const response=await edge(request);
  assert.equal(response.status,200);
  return response.json();
}

const originalFetch=globalThis.fetch;
globalThis.fetch=provider;
try{
  const first=await ok(api('workspace'));
  const map=first.workspace.maps[0],key=accountKey('map',map.id);
  assert.equal(first.actor.id,alice.id);
  const edit=(name,expectedRevision)=>({method:'PUT',body:{changes:[{kind:'map',id:map.id,
    value:{...map,name},expectedRevision}]}});
  const earlier=edit('Admitted before pause',first.revisions[key]);
  hold=true;
  const pending=ok(api('workspace',earlier));
  await Promise.race([saving.promise,pending.then(()=>assert.fail('The save did not reach the store'))]);
  const draining=pause();
  assert.throws(()=>reopen({}),/in flight/);
  await blocked(api('workspace',earlier));
  assert.equal((await store.snapshot()).revision,1);
  hold=false;
  release.resolve();
  await draining;
  const saved=await pending;
  const draft=edit('Retried after pause',saved.revisions[key]);
  const admitted=await store.snapshot();
  assert.equal(admitted.revision,2);
  assert.equal(admitted.records.find(r=>r.id===map.id).value.name,'Admitted before pause');

  // A pending provider rename and a queued profile update still run. Take
  // the comparison point only after both writers have been stopped.
  await outsideWrites('Before independent stops');
  assert.equal(users[1].user_metadata.display_name,'Before independent stops');
  assert.throws(()=>reopen(outside),/providerAuthStopped/);
  outside.providerAuthStopped=true;
  assert.throws(()=>reopen(outside),/outsideJobsStopped/);
  outside.outsideJobsStopped=true;
  const baseline=await store.snapshot(),before=calls.length;
  assert.equal(baseline.revision,admitted.revision+1);
  assert.equal(baseline.records.find(r=>r.id===alice.id).value.name,'Before independent stops');
  assert(!baseline.records.some(r=>r.ownerId===bob.id));
  await outsideWrites('Should stay blocked');

  const attempts=[
    ['workspace',{cookie:access(bob)}],['session',{cookie:refresh}],['workspace',draft],
    ['auth/code',{method:'POST',body:signin}],['auth/verify',{method:'POST',body:verify}],
    ['auth/logout',{method:'POST',cookie:refresh,body:{}}],['admin/test-accounts',{method:'POST'}],
    ['communities/example/workspace',{method:'PUT'}],['activity/read',{method:'POST'}],
    ...['GET','HEAD','OPTIONS','PATCH','DELETE'].map(method=>['future-route',{method}])
  ];
  for(const site of origins){
    for(const [path,opts] of attempts)await blocked(api(path,{...opts,site}));
  }
  assert.equal(calls.length,before,'Paused requests reached Auth or storage');
  assert.deepEqual(await store.snapshot(),baseline);

  // Isolated operator checks while the public gate remains closed.
  assert.equal((await worker.fetch(api('workspace',{cookie:''}),env)).status,401);
  assert.equal((await worker.fetch(api('workspace',{site:origins[1]}),env)).status,403);
  assert.equal((await worker.fetch(api('workspace',{...draft,cookie:access(bob)}),env)).status,403);
  assert.deepEqual(await store.snapshot(),baseline);
  assert.equal(users[1].user_metadata.display_name,'Before independent stops');

  // Simulate an operator confirming recovery and receiving a test alert.
  const passed={...outside,dataChecked:true,accessChecked:true,recoveryConfirmed:true,alertReceived:true};
  for(const check of checks){
    for(const value of [false,undefined]){
      assert.throws(()=>reopen({...passed,[check]:value}),{message:check});
      await blocked(api('workspace',draft));
    }
  }
  reopen(passed);

  // A lost acknowledgement must not duplicate a write. A stale edit must
  // not overwrite the admitted save. A pending edit can then be retried.
  assert.equal((await ok(api('workspace',earlier))).replayed,true);
  assert.equal((await edge(api('workspace',edit('Stale',first.revisions[key])))).status,409);
  assert.equal((await ok(api('workspace',draft))).revision,baseline.revision+1);
  assert.equal((await ok(api('workspace'))).workspace.maps[0].name,'Retried after pause');
  const newcomer=await ok(api('workspace',{cookie:access(bob)}));
  assert.equal(newcomer.actor.id,bob.id);
  assert.equal(newcomer.actor.name,users[1].user_metadata.display_name);
  assert(!newcomer.workspace.maps.some(m=>m.id===map.id));
  await ok(api('workspace',{cookie:access(bob)}));
  const after=await store.snapshot();
  assert.equal(after.revision,baseline.revision+2);
  assert.equal(after.records.filter(r=>r.kind==='profile'&&r.id===bob.id).length,1);
  assert.equal(after.records.filter(r=>r.kind==='map'&&r.ownerId===bob.id).length,1);

  const renewed=await edge(api('session',{cookie:refresh}));
  assert.equal(renewed.status,200);
  assert.equal((await renewed.json()).actor.id,alice.id);
  assert.equal(renewed.headers.getSetCookie().length,2);
  await ok(api('auth/code',{method:'POST',body:signin}));
  assert.equal((await ok(api('auth/verify',{method:'POST',body:verify}))).signedIn,true);
  assert.deepEqual(calls.slice(-3),['/auth/v1/token?grant_type=refresh_token','/auth/v1/otp','/auth/v1/verify']);
  // Another maintenance attempt catches a conflicting in-flight save.
  // An empty queue alone is insufficient to reopen after an error.
  const conflict=edge(api('workspace',edit('Conflicting save',first.revisions[key])));
  await pause();
  assert.equal((await conflict).status,409);
  assert.throws(()=>reopen(passed),/In-flight request failed/);
  await blocked(api('workspace',{cookie:access(bob)}));
  assert.deepEqual(await store.snapshot(),after);
  console.log('Offline maintenance rehearsal passed. '+attempts.length*origins.length+
    ' request cases blocked across four fictional origins. Drain, retry, onboarding and session checks passed. External stops and operator evidence simulated.');
}finally{
  globalThis.fetch=originalFetch;
}
