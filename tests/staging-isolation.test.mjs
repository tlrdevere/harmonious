import assert from 'node:assert/strict';
import {accountKey} from '../dist/account-model.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';
import {memoryStore} from './accounts.test.mjs';

// The Worker handles every request. Each fictional project has its own
// identity directory, pending codes, sessions and disposable workspace.
function installation(name,mode){
  const env={APP_ORIGIN:'https://'+name+'.example.test',SIGNUP_MODE:mode,
    SUPABASE_URL:'https://auth-'+name+'.example.test',SUPABASE_PUBLISHABLE_KEY:name+'-public',
    SUPABASE_SECRET_KEY:name+'-private',BETA_INVITE_EMAILS:'robin@example.test,maya@example.test,noah@example.test'};
  const store=memoryStore(),users=new Map(),pending=new Set(),sessions=new Map();
  const auth=new AccountAuth(env,async(url,{headers,body})=>{
    assert.equal(new URL(url).origin,env.SUPABASE_URL);
    assert.equal(headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
    const input=body&&JSON.parse(body);
    switch(new URL(url).pathname){
      case '/auth/v1/otp':
        if(input.create_user&&!users.has(input.email)){
          users.set(input.email,{id:crypto.randomUUID(),email:input.email,user_metadata:input.data});
        }
        if(users.has(input.email))pending.add(input.email);
        return Response.json({});
      case '/auth/v1/verify': {
        if(input.token!=='123456'||!pending.delete(input.email))return Response.json({},{status:403});
        const user=users.get(input.email),token=crypto.randomUUID();
        user.email_confirmed_at='2026-12-16T00:00:00Z';
        sessions.set('Bearer '+token,user);
        return Response.json({user,access_token:token,refresh_token:crypto.randomUUID()});
      }
      case '/auth/v1/user': {
        const user=sessions.get(headers.authorization);
        return Response.json(user||{},{status:user?200:401});
      }
      case '/auth/v1/logout':
        sessions.delete(headers.authorization);
        return new Response(null,{status:204});
      default: throw Error('Unexpected simulated Auth request');
    }
  });
  return {env,auth,store,users};
}

// Model a visitor with host-only cookies. A domain move changes APP_ORIGIN
// on the same installation. No session transfer or automatic revocation.
function visitor(site,name){
  const email=name.toLowerCase()+'@example.test',cookies=new Map();
  async function api(path,body,status=200,origin=site.env.APP_ORIGIN){
    const request=new Request(origin+'/api/'+path,{
      method:body===undefined?'GET':path==='workspace'?'PUT':'POST',
      headers:{origin,cookie:cookies.get(origin)||'','content-type':'application/json'},
      body:JSON.stringify(body)
    });
    const response=await handleAccountAPI(request,site.env,site);
    assert.equal(response.status,status,path);
    const set=response.headers.getSetCookie();
    if(set.length){
      assert.equal(set.length,2);
      for(const cookie of set){
        assert.match(cookie,/^__Host-.*; Secure/);
        assert.doesNotMatch(cookie,/Domain=/i);
      }
      cookies.set(origin,set.map(cookie=>cookie.split(';')[0]).join('; '));
    }
    return response.json();
  }
  async function enter(intent){
    await api('auth/code',{intent,email,name});
    await api('auth/verify',{email,code:'123456'});
    return api('workspace');
  }
  async function save(change){
    const {actor,workspace,revisions}=await api('workspace');
    const map=workspace.maps.find(m=>m.ownerId===actor.id);
    const expectedRevision=revisions[accountKey('map',map.id)];
    await api('workspace',{changes:[{kind:'map',id:map.id,expectedRevision,value:{...map,...change}}]});
    return map.id;
  }
  return {api,enter,save};
}

const beta=installation('beta','public'),stage=installation('stage','invite');
const member=visitor(beta,'Robin'),robin=visitor(stage,'Robin'),maya=visitor(stage,'Maya'),noah=visitor(stage,'Noah');
const original=await member.enter('signup');
await member.save({name:'Only in the beta',visibility:'shared'});
const baseline=await beta.store.snapshot();

await robin.api('workspace',undefined,401);
await robin.api('auth/code',{intent:'signup',email:'outside@example.test',name:'Outside'},403);
assert.equal(stage.users.size,0);
const initial=await robin.enter('signup');
assert.notEqual(initial.actor.id,original.actor.id);
assert.equal(initial.workspace.maps.length,1);
const first=await robin.save({name:'Only in staging'});
const partner=await maya.enter('signup');
assert(!partner.workspace.maps.some(m=>m.id===first));
const second=await maya.save({visibility:'shared'});
await robin.save({visibility:'shared'});
const {comparisonThread}=await maya.api('comparisons',{aMapId:first,bMapId:second});
assert((await robin.api('workspace')).workspace.comparisonThreads.some(t=>t.id===comparisonThread.id));
const observer=await noah.enter('signup');
assert(observer.workspace.maps.some(m=>m.id===first&&m.name==='Only in staging'));
assert.equal(observer.workspace.comparisonThreads.length,0);

// Sign Robin out explicitly. Maya's original session stays on the old host
// and can still be valid there on rollback, never on the replacement host.
await robin.api('auth/logout',{});
await robin.api('workspace',undefined,401);
const old=stage.env.APP_ORIGIN,next='https://rehearsal.example.test';
stage.env.APP_ORIGIN=next;
await maya.api('workspace',undefined,403,old);
await maya.api('workspace',{changes:[]},403,old);
await maya.api('workspace',undefined,401);
const moved=await robin.enter('signin');
assert.equal(moved.actor.id,initial.actor.id);
assert(moved.workspace.maps.some(m=>m.id===first&&m.name==='Only in staging'));
await robin.save({name:'Saved after moving'});

stage.env.APP_ORIGIN=old;
await robin.api('workspace',undefined,403,next);
await robin.api('workspace',undefined,401);
const restored=await robin.enter('signin');
assert(restored.workspace.maps.some(m=>m.id===first&&m.name==='Saved after moving'));
assert.equal((await maya.api('workspace')).actor.id,partner.actor.id);
assert.deepEqual(await beta.store.snapshot(),baseline);
assert.equal(beta.users.size,1);
assert.deepEqual((await member.api('workspace')).workspace.maps.map(m=>m.name),['Only in the beta']);
console.log('Offline staging checks passed for separate accounts, invited access, saved maps, private comparisons, origin change and rollback.');
