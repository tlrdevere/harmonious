import {QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';
import assert from 'node:assert/strict';
import {fixture,alice,bob,caps} from './facilitation-fixture.mjs';
import {reader} from './scale-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {accountKey} from '../dist/account-model.mjs';
import {makeDefinition} from '../dist/definitions.mjs';
import {handleAccountAPI,accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {SupabaseStore} from '../worker/supabase-store.mjs';

const f=await fixture(),{db,store,env}=f;
const current=caps+',map-deletion-v1,philosophy-v1,questionnaire-v1,large-library-v1,large-roster-v1,inquiry-checks-v1,scoped-records-v1,'+QUESTIONNAIRE_CATALOG_CAPABILITY;
const actors=Array.from({length:8},(_,i)=>reader(i+5));
const rpcNames=[];
const independent='harmonious_commit_independent',strict='harmonious_commit';
// Route the production adapter into the disposable database. A retry after a
// real PT409 must come through the same message handling as a hosted request.
const adapter=new SupabaseStore(env,async(url,options)=>{
  const name=new URL(url).pathname.split('/').at(-1);
  const {p_actor,p_generation,p_changes}=JSON.parse(options.body);
  assert([independent,strict].includes(name));
  rpcNames.push(name);
  try{return Response.json(await store.commit(p_actor,p_generation,p_changes,name===independent));}
  catch(error){return Response.json({message:error.message},{status:error.status});}
});
const commit=adapter.commit.bind(adapter);
function request(actor,client,changes,capabilities=current){
  return handleAccountAPI(new Request(env.APP_ORIGIN+'/api/workspace',{
    method:changes?'PUT':'GET',headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':capabilities},
    body:changes?JSON.stringify({changes,independent:true}):undefined
  }),env,{auth:f.auth(actor),store:client});
}
// Every request reads the same generation. A second read is always fresh.
async function aligned(people,batches=[]){
  const reads=await Promise.all(people.map((a,i)=>store.accountSnapshot(a.id,batches[i])));
  assert.equal(new Set(reads.map(s=>s.revision)).size,1);
  rpcNames.length=0;
  const replies=await Promise.all(people.map(async(a,i)=>{
    let first=true;
    const client={commit,accountSnapshot:async(...args)=>{
      if(!first)return store.accountSnapshot(...args);
      first=false;
      return reads[i];
    }};
    const response=await request(a,client,batches[i]),body=await response.json();
    assert.equal(response.status,200,body.error);
    return body;
  }));
  assert.deepEqual(rpcNames,people.map(()=>independent));
  return replies;
}
try{
  await db.exec('reset role');
  await db.query('insert into auth.users(id) select unnest($1::uuid[])',[actors.map(a=>a.id)]);
  await db.exec('set role service_role');
  const starts=await aligned(actors);
  for(const [i,s] of starts.entries()){
    assert.equal(s.workspace.maps.length,1);
    assert.equal(s.workspace.maps[0].ownerId,actors[i].id);
    assert.equal(s.workspace.maps[0].visibility,'private');
  }
  // Two tabs opening the same new identity must still create one starter.
  const newcomer=reader(100);
  await db.exec('reset role');
  await db.query('insert into auth.users(id) values($1)',[newcomer.id]);
  await db.exec('set role service_role');
  const tabs=await aligned([newcomer,newcomer]);
  assert.deepEqual(tabs[0].workspace.maps,tabs[1].workspace.maps);
  assert.equal(tabs[1].workspace.maps.length,1);

  // Exercise the insert and append cases, including the exact per-row
  // acknowledgements used to advance the browser's autosave baseline.
  for(const round of [1,2]){
    const batches=[];
    for(const actor of actors)batches.push(await f.changes(actor,ws=>{
      if(round===1){
        addNode(ws,actor,'Run buses on Sundays');
        ws.definitions.push(makeDefinition(ws,{type:'definition',title:'Sunday',body:'The last day of the weekend.'},actor.id));
      }else ws.maps[0].nodes.find(n=>n.parent!==null).title='Run buses on weekends';
    }));
    const before=(await store.snapshot()).revision;
    const results=await aligned(actors,batches);
    assert.equal(new Set(results.map(r=>r.revision)).size,actors.length);
    const after=await store.snapshot();
    assert.equal(after.revision,before+actors.length);
    for(const [i,batch] of batches.entries()){
      assert.equal(batch.length,round===1?3:2);
      assert(!results[i].replayed);
      for(const {kind,id,value,expectedRevision} of batch){
        const saved=after.records.find(r=>r.kind===kind&&r.id===id);
        assert.equal(saved.ownerId,actors[i].id);
        assert.deepEqual(saved.value,value);
        assert.equal(saved.revision,expectedRevision+1);
        assert.equal(results[i].revisions[accountKey(kind,id)],saved.revision);
      }
    }
  }

  // The browser cannot opt into a different write protocol. An older tab
  // revalidates the complete view even after an unrelated private rename.
  const rename=(person,name)=>f.changes(person,ws=>{ws.maps.find(m=>m.ownerId===person.id).name=name;});
  const stale=await store.accountSnapshot(alice.id);
  const batch=await rename(alice,'Local buses');
  await saveAccountChanges(store,bob.id,await rename(bob,'Bike routes'));
  let count=0;
  rpcNames.length=0;
  const old={commit,accountSnapshot:(...args)=>++count===1?stale:store.accountSnapshot(...args)};
  assert.equal((await request(alice,old,batch,current.replace(',scoped-records-v1',''))).status,200);
  assert.deepEqual(rpcNames,[strict,strict]);
  assert.equal(count,2);

  // Editing an existing map with a local idea and no new idea row still
  // works after another author's edit. A missing RPC never falls back.
  const actor=actors[0],pending=await rename(actor,'Regional buses'),prior=await store.accountSnapshot(actor.id,pending);
  await saveAccountChanges(store,bob.id,await rename(bob,'Safe bike routes'));
  const staged={commit,accountSnapshot:async()=>prior};
  rpcNames.length=0;
  assert.equal((await request(actor,staged,pending)).status,200);
  assert.deepEqual(rpcNames,[independent]);
  assert.equal((await accountWorkspace(store,actor)).workspace.maps[0].name,'Regional buses');
  const calls=[];
  const failed=new SupabaseStore(env,async url=>{calls.push(url);return Response.json({message:'offline'},{status:503});});
  const edit=await rename(actor,'Another edit');
  const response=await request(actor,{...store,commit:failed.commit.bind(failed)},edit);
  assert.equal(response.status,503);
  assert.deepEqual(calls,[env.SUPABASE_URL+'/rest/v1/rpc/'+independent]);
  assert.equal((await accountWorkspace(store,actor)).workspace.maps[0].name,'Regional buses');

  // A second tab changes the display name after the first prepared a rename.
  // The owner keeps exact replay data. Peers see the current profile.
  await saveAccountChanges(store,bob.id,await f.changes(bob,ws=>{ws.maps[0].visibility='shared';}));
  const title=await rename(bob,'Bike network'),oldView=await store.accountSnapshot(bob.id,title);
  await saveAccountChanges(store,bob.id,[{kind:'profile',id:bob.id,expectedRevision:1,value:{...bob,name:'River'}}]);
  const result=await saveAccountChanges({commit,accountSnapshot:async()=>oldView},bob.id,title);
  const replay=await saveAccountChanges(store,bob.id,title);
  assert.equal(replay.replayed,true);
  assert.deepEqual(replay.revisions,result.revisions);
  const peer=(await accountWorkspace(store,alice)).workspace.maps.find(m=>m.id===title[0].id);
  assert.equal(peer.name,'Bike network');
  assert.equal(peer.person,'River');
}finally{
  await db.close();
}
console.log('Independent first sign-ins, map and idea saves, revision acknowledgements, older clients and RPC failure checks passed.');
