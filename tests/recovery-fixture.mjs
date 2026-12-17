import assert from 'node:assert/strict';
import {accountKey,accountChanges,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,endorseNodes,synchronizeIdeas} from '../dist/adoption.mjs';
import {exampleMap} from '../dist/data.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {accountWorkspace,deleteAccountMap,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';
import {handleSafety} from '../worker/member-safety.mjs';
import {FacilitationAPI} from '../worker/facilitation-api.mjs';
import {testEmail} from '../worker/test-accounts.mjs';

const firstWording='Try free rides on the north route';
const published='Pilot free weekend buses on two routes';
const note='A Saturday pass would help me reach the library.';
const proposal='How would the evening routes reach shift workers?';
const map=(ws,id)=>ws.maps.find(m=>m.id===id);
function position(route,title,summary){
  const nodeId='node-'+crypto.randomUUID();
  route.nodes.push({...exampleMap().find(n=>n.parent==='action'),id:nodeId,title,summary});
  return {type:'node',mapId:route.id,nodeId};
}

// Only the fictional participant has a test-account entry. No Auth service
// or credential is needed for the organizer's eligibility check.
function facilitation(store,{alice,organizer},actor){
  const env={TEST_ACCOUNT_ADMIN_ID:organizer.id,SUPABASE_URL:'https://recovery.invalid',SUPABASE_SECRET_KEY:''};
  const auth={env,async fetcher(url,{method}){
    assert.equal(method,'GET');
    assert.equal(url,env.SUPABASE_URL+'/auth/v1/admin/users/'+alice.id);
    return Response.json({id:alice.id,email:testEmail('rider'),user_metadata:{display_name:alice.name},
      app_metadata:{harmonious_test_account:true,test_username:'rider',created_by:organizer.id}});
  }};
  return new FacilitationAPI(store,auth,env,actor);
}

async function changes(store,actor,edit){
  const {workspace:ws,ownedKeys,revisions}=await accountWorkspace(store,actor);
  const records=()=>ownedAccountRecords(ws,actor.id,ownedKeys);
  const before=new Map(records().map(r=>[accountKey(r.kind,r.id),r.value]));
  edit(ws);
  for(const m of ws.maps)if(m.ownerId===actor.id)synchronizeIdeas(ws,m);
  return accountChanges(records(),before,revisions);
}

const safety=(store,env,actor,command,input={})=>
  handleSafety(store,env,actor,command,{actorId:actor.id,...input});
const reportSettings=admin=>({TEST_ACCOUNT_ADMIN_ID:admin.id,REPORT_ADMIN_ID:admin.id});

async function checkPair(store,{organizer,outsider},{adminMap,memberMap,thread,entry},visible){
  for(const [viewer,otherMap] of [[organizer,memberMap],[outsider,adminMap]]){
    const {workspace}=await accountWorkspace(store,viewer);
    assert.equal(workspace.maps.some(m=>m.id===otherMap&&!m.unavailable),visible);
    assert.equal(workspace.comparisonThreads.some(t=>t.id===thread),visible);
    assert.equal(workspace.discussions.some(d=>d.id===entry),visible);
  }
}

// Keep a second comparison so the original pair's grants, alerts and
// conversations are still exercised while a member blocks the admin.
async function seedSafety(store,actors,save){
  const {organizer,outsider,bob}=actors;
  let adminMap,privateMap,target,entry;
  await save(organizer,ws=>{
    const route=createOwnedMap(ws,{ownerId:organizer.id,name:'Service hours'});
    route.visibility='shared';
    adminMap=route.id;
  });
  await save(outsider,ws=>{
    privateMap=ws.maps.find(m=>m.ownerId===outsider.id&&m.visibility==='private').id;
    const route=createOwnedMap(ws,{ownerId:outsider.id,name:'Sunday service'});
    route.visibility='shared';
    target=position(route,'Add earlier trips','Start service at seven.');
  });
  const memberMap=target.mapId;
  const {comparisonThread:{id:thread}}=await startAccountComparison(store,organizer.id,{aMapId:adminMap,bMapId:memberMap});
  await save(organizer,ws=>{
    const question=makeDiscussion(ws,{comparisonId:thread,kind:'interaction',action:'request_explanation',
      target,body:'Which routes need earlier trips?',interaction:{mode:'inquiry',options:[]}},organizer.id);
    ws.discussions.push(question);
    entry=question.id;
  });
  const pair={adminMap,memberMap,privateMap,thread,entry};
  await checkPair(store,actors,pair,true);
  const reports=reportSettings(organizer);
  const payload={target:{kind:'node',mapId:memberMap,nodeId:target.nodeId},reason:'Other',note:'Fixture only'};
  const {enabled,proof}=await safety(store,reports,bob,'preview',payload);
  assert(enabled);
  await safety(store,reports,bob,'report',{...payload,proof});
  await safety(store,{},outsider,'block',{targetId:organizer.id,blocked:true});
  await checkPair(store,actors,pair,false);
  assert.equal((await safety(store,reports,organizer,'queue')).items.length,1);
  return pair;
}

async function verifySafety(store,actors,pair){
  const {organizer,outsider,bob}=actors;
  await checkPair(store,actors,pair,false);
  const blocks=await safety(store,{},outsider,'list');
  assert.deepEqual(blocks.blockedMembers.map(m=>m.id),[organizer.id]);
  assert.equal((await safety(store,reportSettings(organizer),organizer,'queue')).items.length,0);
  // Use the separate read-only inspection view with the report inbox disabled.
  const moderation={TEST_ACCOUNT_ADMIN_ID:organizer.id,MODERATION_ADMIN_ID:organizer.id};
  const shared={mapId:pair.memberMap};
  assert.equal((await safety(store,moderation,organizer,'inspect',shared)).id,pair.memberMap);
  await assert.rejects(safety(store,moderation,organizer,'inspect',{mapId:pair.privateMap}),{status:404});
  await assert.rejects(safety(store,moderation,organizer,'queue'),{status:403});
  await assert.rejects(safety(store,moderation,bob,'inspect',shared),{status:403});
  await assert.rejects(safety(store,reportSettings(organizer),organizer,'inspect',shared),{status:403});
}

export async function seedRecovery(store,actors,{withSafety=false}={}){
  const {alice,bob,organizer}=actors;
  for(const actor of Object.values(actors))await accountWorkspace(store,actor);
  const manager=facilitation(store,actors,organizer);
  const command=(action,input)=>manager.command(action,{participantId:alice.id,operationId:crypto.randomUUID(),...input});
  const save=async(actor,edit)=>saveAccountChanges(store,actor.id,await changes(store,actor,edit));
  let source,target,surveyId,deletedId,placementId;

  await command('grant',{expectedVersion:0,attested:true});
  await command('record',{grantVersion:1,method:'directed',attested:true,changes:await changes(store,alice,ws=>{
    source=position(ws.maps.find(m=>m.ownerId===alice.id),firstWording,'Count weekend riders for two months before extending the trial.');
  })});
  await save(alice,ws=>{
    const route=map(ws,source.mapId);
    route.nodes.find(n=>n.id===source.nodeId).title=published;
    route.visibility='shared';
    const survey=createOwnedMap(ws,{ownerId:alice.id,name:'Transit questionnaire'});
    surveyId=survey.id;
    submitQuestionnaire(startQuestionnaire(survey),{4:{rating:4,note}});
    const obsolete=createOwnedMap(ws,{ownerId:alice.id,name:'Superseded timetable'});
    obsolete.visibility='private';
    deletedId=obsolete.id;
  });
  await deleteAccountMap(store,alice,{id:deletedId,expectedRevision:1});
  // Exercise explicit publication and withdrawal before the backup.
  await save(alice,ws=>{map(ws,surveyId).visibility='shared';});
  assert(map((await accountWorkspace(store,bob)).workspace,surveyId));
  await save(alice,ws=>{map(ws,surveyId).visibility='private';});

  await save(bob,ws=>{
    target=position(ws.maps.find(m=>m.ownerId===bob.id),'Extend evening service on weekdays','Run the last bus after the evening shift ends.');
    map(ws,target.mapId).visibility='shared';
    const placement=createOwnedMap(ws,{ownerId:bob.id,name:'My commute'});
    placement.visibility='private';
    placementId=placement.id;
    endorseNodes(ws,{participantId:bob.id,sourceMapId:source.mapId,anchorId:source.nodeId,
      nodeIds:[source.nodeId],targetMapId:placementId}).method='authenticated';
  });
  const {comparisonThread:{id:comparisonId}}=await startAccountComparison(store,alice.id,{aMapId:source.mapId,bMapId:target.mapId});
  const [sign]=(await handleActivity(store,alice,'list')).items;
  assert.equal(sign.eventType,'cosigned');
  await handleActivity(store,alice,'read',{ids:[sign.id],read:true});
  await handleActivity(store,alice,'mute',{comparisonId,muted:true});
  await save(bob,ws=>{
    ws.discussions.push(makeDiscussion(ws,{comparisonId,kind:'counterpart',action:'counterpart',target},bob.id));
  });
  const {draftId}=await command('draft',{grantVersion:1,changes:await changes(store,alice,ws=>{
    ws.discussions.push(makeDiscussion(ws,{comparisonId,kind:'interaction',action:'dispute',target,
      body:proposal,interaction:{mode:'argument',options:['feasibility']}},alice.id));
  })});
  const blockedPair=withSafety?await seedSafety(store,actors,save):null;
  const {revision,facilitationHistory}=await store.snapshot();
  const [latest]=(await handleActivity(store,alice,'list')).items;
  return {revision,source,surveyId,deletedId,placementId,comparisonId,draftId,eventId:latest.id,auditId:facilitationHistory.at(-1).id,blockedPair};
}

export async function verifyRecovery(store,actors,expected){
  const {alice,bob,organizer,outsider}=actors;
  const {revision,source,surveyId,deletedId,placementId,comparisonId,draftId,eventId,auditId}=expected;
  const snapshot=await store.snapshot();
  assert.equal(snapshot.revision,revision);
  if(expected.blockedPair)await verifySafety(store,actors,expected.blockedPair);
  for(const {id,name} of Object.values(actors)){
    assert(snapshot.records.some(r=>r.kind==='profile'&&r.id===id&&r.value.name===name));
  }
  assert(snapshot.records.some(r=>r.kind==='map'&&r.id===deletedId&&r.value.deletedAt));
  const {workspace:owner}=await accountWorkspace(store,alice);
  const {workspace:peer}=await accountWorkspace(store,bob);
  const {workspace:other}=await accountWorkspace(store,outsider);
  const manager=facilitation(store,actors,organizer),participant=facilitation(store,actors,alice);
  const {workspace:assisted}=await manager.workspace(alice.id,1);

  assert(!map(owner,deletedId));
  const survey=map(owner,surveyId);
  assert.equal(survey.visibility,'private');
  assert.equal(survey.questionnaire.status,'submitted');
  const answer=survey.nodes.find(n=>n.questionnaireItem===4);
  assert.equal(answer.questionnaireRating,4);
  assert.equal(answer.details,note);
  const node=map(owner,source.mapId).nodes.find(n=>n.id===source.nodeId);
  const versions=ws=>ws.ideas.find(i=>i.id===node.ideaId).versions;
  assert.deepEqual(versions(owner).map(v=>v.content.title),[firstWording,published]);
  for(const ws of [peer,other]){
    assert.equal(versions(ws)[0].redacted,true);
    assert.equal(versions(ws)[1].content.title,published);
  }
  for(const ws of [peer,other,assisted]){
    assert(!map(ws,surveyId));
    assert(!JSON.stringify(ws).includes(note));
  }
  assert.equal(map(peer,placementId).visibility,'private');
  assert.equal(peer.endorsements[0].entries[0].targetMapId,placementId);
  assert.equal(owner.endorsements[0].entries[0].targetMapId,null);
  assert(!JSON.stringify(owner).includes(placementId));
  assert(!JSON.stringify(other).includes(placementId));
  assert.equal(other.comparisonThreads.length,0);
  assert.equal(other.discussions.length,0);
  assert(owner.facilitationHistory.some(r=>r.recordId===source.mapId&&r.operatorId===organizer.id&&
    r.participantId===alice.id&&r.method==='directed'&&r.nodes.includes(source.nodeId)));
  assert.equal(owner.facilitationHistory.at(-1).id,auditId);

  const inbox=await handleActivity(store,alice,'list');
  assert.deepEqual(inbox.mutedComparisons,[comparisonId]);
  assert.equal(inbox.unreadCount,0);
  assert.equal(inbox.items.length,2);
  assert(inbox.items.some(e=>e.eventType==='cosigned'&&e.read));
  assert(inbox.items.some(e=>e.id===eventId&&e.eventType==='counterpart_requested'&&e.suppressed));
  assert.equal((await handleActivity(store,bob,'list')).items.length,0);
  await assert.rejects(()=>handleActivity(store,outsider,'open',{id:eventId}),{status:404});

  const menu=await participant.list();
  assert(menu.grants.some(g=>g.operatorId===organizer.id&&g.active&&g.version===1));
  const draft=menu.drafts.find(d=>d.id===draftId);
  assert.equal(draft.state,'pending');
  const [change]=draft.changes;
  assert.equal(change.value.body,proposal);
  for(const ws of [owner,peer,other])assert(!ws.discussions.some(d=>d.id===change.id));
  assert.equal((await facilitation(store,actors,bob).list()).drafts.length,0);
  const approval={participantId:alice.id,operationId:crypto.randomUUID(),grantVersion:1,draftId,draftVersion:draft.version};
  await assert.rejects(()=>facilitation(store,actors,outsider).command('approve',approval),{status:403});
  await assert.rejects(()=>manager.workspace(alice.id,2),{status:403});

  // A single approval exercises both restored identity sequences and the
  // triggers that publish an activity event and record its attribution.
  await participant.command('approve',approval);
  const after=await store.snapshot();
  assert.equal(after.revision,revision+1);
  assert(after.facilitationDrafts.some(d=>d.id===draftId&&d.state==='approved'&&d.endedBy===alice.id));
  const receipt=after.facilitationHistory.at(-1);
  assert(BigInt(receipt.id)>BigInt(auditId));
  assert.equal(receipt.draftId,draftId);
  assert.equal(receipt.recordId,change.id);
  assert.equal(receipt.operatorId,alice.id);
  assert.equal(receipt.participantId,alice.id);
  assert.equal(receipt.method,'direct');
  assert.equal(receipt.enteredBy,organizer.id);
  const updated=await handleActivity(store,bob,'list');
  assert.equal(updated.unreadCount,1);
  const [event]=updated.items;
  assert(BigInt(event.id)>BigInt(eventId));
  assert.equal(event.recordId,change.id);
  assert.equal(event.body,proposal);
  assert.equal(event.actorName,alice.name);
  assert.equal(event.recorderName,organizer.name);
}
