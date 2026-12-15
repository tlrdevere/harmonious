import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer,outsider} from './facilitation-fixture.mjs';
import {FacilitationAPI} from '../worker/facilitation-api.mjs';
import {handleAccountAPI,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const f=await fixture(),{store,env,db}=f;
const scoped={...store,snapshot:()=>assert.fail('Unexpected installation-wide read')};
const api=actor=>new FacilitationAPI(scoped,f.auth(actor),env,actor);
const legacy=actor=>new FacilitationAPI({snapshot:store.snapshot},f.auth(actor),env,actor);
const command=(actor,action,input)=>api(actor).command(action,{operationId:crypto.randomUUID(),...input});
// The previous aggregation did not define grant or draft order.
async function comparableMenu(client){
  const list=await client.list();
  list.grants.sort((a,b)=>a.participantId.localeCompare(b.participantId));
  list.drafts.sort((a,b)=>a.id.localeCompare(b.id));
  return list;
}
const ctx=actor=>({participantId:actor.id,grantVersion:1});
const own=(ws,actor)=>ws.maps.find(map=>map.ownerId===actor.id);
try{
  // An admin page asks for only the IDs returned by its Auth page.
  assert.deepEqual(await store.profileNames([]),[]);
  assert.deepEqual(await store.profileNames([alice.id,alice.id]),[alice]);
  await saveAccountChanges(scoped,bob.id,[{kind:'profile',id:bob.id,expectedRevision:1,value:{...bob,name:'Blair'}}]);
  const request=new Request(env.APP_ORIGIN+'/api/admin/test-accounts?page=1');
  const response=await handleAccountAPI(request,env,{auth:f.auth(organizer),store:{
    ...scoped,profileNames(ids){assert.deepEqual(ids,[alice.id,bob.id]);return store.profileNames(ids);}
  }});
  assert.equal(response.status,200);
  assert.equal((await response.json()).accounts[1].name,'Blair');

  // The organizer can review both participants. Each participant has access
  // to their own draft, one reviewer and only the draft's current map.
  const drafts=new Map();
  for(const actor of [alice,bob]){
    await command(organizer,'grant',{participantId:actor.id,expectedVersion:0,attested:true});
    const changes=await f.changes(actor,ws=>{own(ws,actor).nodes[0].summary='Proposed for '+actor.name;});
    const saved=await command(organizer,'draft',{...ctx(actor),changes});
    drafts.set(actor.id,saved.draftId);
  }
  const menu=await scoped.facilitationSnapshot(alice.id,false);
  assert.deepEqual(menu.records.filter(r=>r.kind==='profile').map(r=>r.id),[alice.id,organizer.id]);
  assert.deepEqual(menu.records.filter(r=>r.kind!=='profile').map(r=>[r.kind,r.ownerId]),[['map',alice.id]]);
  assert.deepEqual(menu.facilitationDrafts.map(d=>d.id),[drafts.get(alice.id)]);
  assert.deepEqual(menu.facilitationOperations,[]);
  assert(!JSON.stringify(menu).includes('Proposed for Bob'));
  for(const actor of [alice,bob,organizer,outsider]){
    assert.deepEqual(await comparableMenu(api(actor)),await comparableMenu(legacy(actor)));
  }
  const delegated=await scoped.facilitationSnapshot(organizer.id,true,'workspace',ctx(alice));
  assert.equal(delegated.facilitationDrafts.length,0);
  assert.equal(delegated.facilitationOperations.length,0);
  assert(!delegated.records.some(r=>r.kind==='map'&&r.ownerId!==alice.id));
  assert.deepEqual(await api(organizer).workspace(alice.id,1),await legacy(organizer).workspace(alice.id,1));
  await assert.rejects(()=>scoped.facilitationSnapshot(outsider.id,false,'workspace',ctx(alice)),e=>e.status===403);

  const approval={...ctx(alice),draftId:drafts.get(alice.id),draftVersion:1,operationId:crypto.randomUUID()};
  await api(alice).command('approve',approval);
  const retry=await scoped.facilitationSnapshot(alice.id,false,'approve',approval);
  assert.deepEqual(retry.facilitationOperations.map(o=>o.id),[approval.operationId]);
  assert.equal((await api(alice).command('approve',approval)).replayed,true);
  assert.deepEqual(await api(organizer).workspace(alice.id,1),await legacy(organizer).workspace(alice.id,1));
  await command(alice,'revoke',{participantId:alice.id,expectedVersion:1});
  const revoked=await scoped.facilitationSnapshot(organizer.id,true);
  assert(!revoked.facilitationDrafts.some(d=>d.participantId===alice.id));
  assert(!revoked.records.some(r=>r.kind==='map'&&r.ownerId===alice.id));
  await assert.rejects(()=>api(organizer).workspace(alice.id,1),e=>e.status===403);

  // A participant can start a questionnaire on a map after a draft is saved.
  // No answers, proposed changes or review data for that map should be read.
  const mutate=async(actor,fn)=>saveAccountChanges(scoped,actor.id,await f.changes(actor,ws=>fn(own(ws,actor))));
  const secret='Private survey answer';
  let source,other;
  await mutate(bob,map=>{
    source=map.id;
    submitQuestionnaire(startQuestionnaire(map),{4:{rating:3,note:secret}});
  });
  for(const [actor,manager] of [[organizer,true],[bob,false]]){
    const list=await scoped.facilitationSnapshot(actor.id,manager);
    assert(!JSON.stringify(list).includes(secret));
    assert(!JSON.stringify(list).includes('Proposed for Bob'));
    assert.deepEqual(await comparableMenu(api(actor)),await comparableMenu(legacy(actor)));
  }
  await assert.rejects(()=>command(bob,'approve',{...ctx(bob),draftId:drafts.get(bob.id),draftVersion:1}),/owner/);
  await mutate(bob,map=>{map.visibility='shared';});
  await mutate(alice,map=>{other=map.id;map.visibility='shared';});
  const {comparisonThread}=await startAccountComparison(scoped,alice.id,{aMapId:other,bMapId:source});
  const protectedDraft=async value=>(await db.query('select harmonious_protected_draft($1) as protected',
    [JSON.stringify([{kind:'discussion',id:'future',value}])])).rows[0].protected;
  const threadOnly={history:[{comparisonId:comparisonThread.id}]};
  assert.equal(await protectedDraft(threadOnly),false);
  await mutate(bob,map=>{map.visibility='private';});
  assert.equal(await protectedDraft(threadOnly),true);
  assert.equal(await protectedDraft({history:[{interaction:{reference:{target:{mapId:source}}}}]}),true);
  assert.equal(await protectedDraft({history:[{sourceMapId:other}]}),false);
  // A current organizer can grant permission before the first sign-in.
  // The two grant reads need only check that a profile does not exist yet.
  const newcomer={...f.users[0],id:crypto.randomUUID(),user_metadata:{display_name:'New reader'}};
  f.users.push(newcomer);
  await db.exec('reset role');
  await db.query('insert into auth.users values ($1)',[newcomer.id]);
  await db.exec('set role service_role');
  const grant={participantId:newcomer.id,expectedVersion:0,attested:true};
  assert.deepEqual((await scoped.facilitationSnapshot(organizer.id,true,'grant',grant)).records,[]);
  await command(organizer,'grant',grant);
  const fresh=await api(organizer).workspace(newcomer.id,1);
  assert.equal(fresh.actor.name,'New reader');
  assert.equal(fresh.workspace.maps.filter(m=>m.ownerId===newcomer.id).length,1);
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    for(const sql of ["select harmonious_profile_names('{}')","select harmonious_protected_draft('[]')",
      "select harmonious_facilitation_snapshot(null,false,'list','{}')"]){
      await assert.rejects(()=>db.query(sql),e=>e.code==='42501');
    }
    await db.exec('reset role');
  }
}finally{
  await db.close();
}
console.log('Scoped admin names, facilitator menu and workspace parity, exact retry, revocation, questionnaire retraction and grants passed.');
