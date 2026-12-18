import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {accountChanges,accountKey,ownedAccountRecords,INQUIRY_CAPABILITY} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {newId,validateWorkspace} from '../dist/workspace.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {LOCAL_VERSION,QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {standstillState,standstillProposalMetadata,standstillEventMetadata} from '../dist/standstill.mjs';

const {db,env,owner,guest,third,store,auth}=await membershipFixture();
const oldClient='community-membership-v1,community-workspace-v1,community-questionnaire-v1';
const priorClient=oldClient+',community-conversations-v1';
const beforeChecks={'X-Harmonious-Capabilities':priorClient+','+QUESTIONNAIRE_CATALOG_CAPABILITY};
const capabilities=beforeChecks['X-Harmonious-Capabilities']+','+INQUIRY_CAPABILITY;
async function request(person,path,status=200,{body,method=body?'POST':'GET',headers,backend=store}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities,...headers}
  }),env,{store:backend,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,status,[person.name,method,path,data.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status===409&&headers===beforeChecks){
    assert.deepEqual(Object.keys(data).sort(),['code','error','requiredCapability']);
    assert.equal(data.code,'CLIENT_UPDATE_REQUIRED');
    assert.equal(data.requiredCapability,'inquiry-checks-v1');
  }else if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const command=(person,action,args)=>request(person,'communities/'+action,200,{body:{actorId:person.id,...args}});
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const scope=g=>({communityId:g.communityId,...access(g)});
const target=g=>({targetId:g.membershipId,targetRevision:g.permissionRevision});
async function current(person,communityId){
  const {communities}=await request(person,'communities');
  return {person,communityId,...access(communities.find(g=>g.id===communityId))};
}
async function create(name){
  const {communityId}=await command(owner,'create',{name,purpose:'Explore our maps.',requestId:crypto.randomUUID()});
  return current(owner,communityId);
}
async function admit(group,person){
  const {code}=await command(owner,'invite',{...scope(group),email:person.email});
  const {invitationId}=await command(person,'preview',{code});
  await command(person,'join',{code,invitationId});
  return current(person,group.communityId);
}
const route=(g,action='workspace')=>'communities/'+g.communityId+'/'+action;
const read=(g,status,options)=>request(g.person,route(g)+'?'+new URLSearchParams(access(g)),status,options);
const share=(g,mapId,visibility,expectedRevision,status)=>request(g.person,route(g,'sharing'),status,
  {body:{...access(g),mapId,visibility,expectedRevision}});
const revision=(view,id)=>view.revisions[accountKey('map',id)];
const mapIn=(view,id)=>view.workspace.maps.find(m=>m.id===id);
const without=(view,...values)=>{
  for(const value of values)assert(!JSON.stringify(view).includes(value),'Unexpected disclosure: '+value);
};
function changes({workspace,actor,ownedKeys,revisions},edit){
  const own=ws=>ownedAccountRecords(ws,actor.id,ownedKeys);
  const baseline=new Map(own(workspace).map(r=>[accountKey(r.kind,r.id),r.value]));
  const candidate=structuredClone(workspace);
  edit(candidate,actor);
  for(const m of candidate.maps)if(m.ownerId===actor.id)synchronizeIdeas(candidate,m);
  validateWorkspace(candidate);
  return accountChanges(own(candidate),baseline,revisions);
}

const post=(g,part,input,status,options)=>request(g.person,route(g,part),status,{body:{...access(g),...input},...options});
const put=(g,data,status,backend)=>request(g.person,route(g),status,{method:'PUT',body:{...access(g),...data},backend});
const list=(g,params={},status)=>request(g.person,route(g,'activity')+'?'+new URLSearchParams({...access(g),...params}),status);
const open=(g,id,status)=>post(g,'activity/open',{id},status);
function node(ws,map,title){
  const n=createChildStatement(map.nodes,'status',newId('node')).node;
  n.title=title;map.nodes.push(n);synchronizeIdeas(ws,map);
  return {type:'node',mapId:map.id,nodeId:n.id};
}
async function makeMap(g,title){
  let target;
  const batch=changes(await read(g),(ws,actor)=>{
    const map=createOwnedMap(ws,{ownerId:actor.id,name:title});
    map.visibility='private';target=node(ws,map,title);
  });
  await put(g,{changes:batch});
  return target;
}
async function visibility(g,{mapId},visibility){
  await share(g,mapId,visibility,revision(await read(g),mapId));
}
async function prepare(g,thread,input){
  const view=await read(g),map=view.workspace.maps.find(m=>m.ownerId===g.membershipId&&[thread.aMapId,thread.bMapId].includes(m.id));
  const batch=changes(view,ws=>{
    const data=typeof input==='function'?input(ws):input;
    ws.discussions.push(makeDiscussion(ws,{...data,comparisonId:thread.id},g.membershipId));
  });
  return {changes:batch,discussionAudience:{[thread.id]:{visibility:map.visibility,revision:revision(view,map.id)}}};
}
const item=batch=>batch.changes.find(c=>c.kind==='discussion').value;
const entry=r=>({type:'entry',entryId:r.id});
try{
  const a=await create('Oak Street'),b=await admit(a,guest),c=await admit(a,third);
  const river=await create('River Club'),other=await admit(river,guest);
  const mine=await makeMap(a,'Local food'),theirs=await makeMap(b,'Seasonal choices');
  await visibility(b,theirs,'shared');
  const pair={aMapId:mine.mapId,bMapId:theirs.mapId};
  const oldHeaders={'X-Harmonious-Capabilities':oldClient};
  await post(a,'comparisons',pair,409,{headers:oldHeaders});
  await post(a,'comparisons',pair,403,{headers:{'X-Harmonious-Participant':owner.id}});
  await post(b,'comparisons',pair,404);
  await post(c,'comparisons',pair,404);
  await post(other,'comparisons',pair,404);
  const {comparisonThread:t}=await post(a,'comparisons',pair);
  const question=body=>({kind:'interaction',action:'request_explanation',target:theirs,body,
    interaction:{mode:'inquiry',options:[]}});
  const privateDraft=await prepare(a,t,question('For my own review'));
  await put(a,privateDraft);
  await read(a,409,{headers:oldHeaders});
  without(await read(b,200,{headers:oldHeaders}),t.id,item(privateDraft).body);
  assert.deepEqual((await list(b)).items,[]);
  const pending=await prepare(a,t,question('Private until reviewed again'));
  // A different tab shares the map while an earlier private save is queued.
  const stale={...store,async saveCommunityWorkspace(...args){
    await visibility(a,mine,'shared');
    return store.saveCommunityWorkspace(...args);
  }};
  await put(a,pending,409,stale);
  const shared=await read(b);
  assert(shared.workspace.discussions.some(d=>d.id===item(privateDraft).id));
  without(shared,item(pending).body);
  assert.equal((await list(b)).unreadCount,0);
  const reverse=await post(b,'comparisons',{aMapId:theirs.mapId,bMapId:mine.mapId});
  assert.deepEqual(reverse.comparisonThread,t);
  await post(c,'comparisons',pair,404);
  const batch=await prepare(a,t,question('Why do seasons matter?')),q=item(batch);
  await put(a,{changes:batch.changes},409);
  await put(a,batch);
  assert.equal((await put(a,batch)).replayed,true);
  const inbox=await list(b);
  assert.equal(inbox.unreadCount,1);assert.equal(inbox.items.length,1);
  const notice=inbox.items[0];
  assert.equal(notice.body,q.body);assert.equal(notice.route.entry,q.id);
  assert.equal((await open(b,notice.id)).workspaceEnvelope.actor.id,b.membershipId);
  // An unrelated alert opens a complete workspace. An old client should
  // only have to refresh while a newer questionnaire is actually visible.
  const oldOpen=status=>post(b,'activity/open',{id:notice.id},status,{headers:{'X-Harmonious-Capabilities':priorClient}});
  const offer=await post(a,'questionnaire',{enabled:true,version:LOCAL_VERSION,expectedRevision:0});
  let localId;
  const localBatch=changes(await read(a),(ws,actor)=>{
    const map=createOwnedMap(ws,{ownerId:actor.id,name:'Local test'});
    map.visibility='private';localId=map.id;
    submitQuestionnaire(startQuestionnaire(map,LOCAL_VERSION),{1:{rating:4}});
  });
  await put(a,{changes:localBatch,questionnaireRevision:offer.questionnaireSetting.revision});
  without(await oldOpen(200),localId);
  await visibility(a,{mapId:localId},'shared');
  await oldOpen(409);
  assert.equal(mapIn((await open(b,notice.id)).workspaceEnvelope,localId).questionnaire.version,LOCAL_VERSION);
  await visibility(a,{mapId:localId},'private');
  without(await oldOpen(200),localId);
  await open(a,notice.id,404);
  await open(c,notice.id,404);
  await open(other,notice.id,404);
  await post(c,'activity/read',{ids:[notice.id],read:true},404);
  await post(c,'activity/mute',{comparisonId:t.id,muted:true},404);
  assert.deepEqual((await list(other)).items,[]);
  await post(b,'activity/read',{ids:[notice.id],read:true});
  await post(b,'activity/mute',{comparisonId:t.id,muted:true});
  const muted=await prepare(a,t,question('A second question'));
  await put(a,muted);
  const silenced=await list(b);
  assert.equal(silenced.unreadCount,0);assert.equal(silenced.items[0].suppressed,true);
  assert.deepEqual(silenced.mutedComparisons,[t.id]);
  assert.deepEqual((await list(b,{filter:'unread'})).items,[]);
  await post(b,'activity/read',{ids:silenced.items.map(row=>row.id),snapshotToken:'wrong',read:false},409);
  await post(b,'activity/read',{ids:silenced.items.map(row=>row.id),snapshotToken:silenced.snapshotToken,read:false});
  assert.equal((await list(b)).unreadCount,2);
  await post(b,'activity/mute',{comparisonId:t.id,muted:false});
  const answer=reference=>({kind:'interaction',action:'respond',target:entry(q),body:'Private reply.',
    interaction:{mode:'inquiry',options:['answer'],reference}});
  await put(b,await prepare(b,t,answer(theirs)));
  let added;
  const withNode=await prepare(b,t,ws=>{
    const map=ws.maps.find(m=>m.id===theirs.mapId);map.revision++;
    added=node(ws,map,'A shared observation');
    return answer(added);
  });
  await put(b,withNode);
  assert.equal((await put(b,withNode)).replayed,true);
  const replies=await list(a);
  assert.equal(replies.unreadCount,2);
  const opened=await open(a,replies.items[0].id);
  assert.equal(opened.item.route.entry,item(withNode).id);
  assert.equal(opened.workspaceEnvelope.workspace.discussions.find(d=>d.id===item(withNode).id).interaction.reference.target.nodeId,added.nodeId);
  const thirdView=await read(c);
  assert(mapIn(thirdView,theirs.mapId).nodes.some(n=>n.id===added.nodeId));
  without(thirdView,t.id,q.id,q.body,item(withNode).id,item(withNode).body);
  assert.deepEqual(thirdView.workspace.comparisonThreads,[]);
  assert.deepEqual((await list(c)).items,[]);
  assert.equal((await list(c)).unreadCount,0);
  const send=async(g,data)=>{const batch=await prepare(g,t,data);await put(g,batch);return item(batch);};
  const request=await send(a,{kind:'counterpart',action:'counterpart',target:mine,body:'Related?'});
  await send(b,{kind:'reply',action:'no_position',target:entry(request),layer:'inquiries',body:'Unsure.'});
  assert.equal((await list(a)).items[0].eventType,'counterpart_decision');
  const dispute=await send(a,{kind:'interaction',action:'dispute',target:theirs,body:'Which evidence?',
    interaction:{mode:'argument',options:['factual_basis']}});
  const response=await send(b,{kind:'interaction',action:'respond',target:entry(dispute),body:'Our measurements.',
    interaction:{mode:'argument',options:['reply'],replyTo:{entryId:dispute.id,version:dispute.version}}});
  const proposal=await send(a,ws=>({kind:'standstill',action:'propose_standstill',target:theirs,body:'Different standards.',
    standstill:standstillProposalMetadata(ws,t.id,response.id)}));
  await send(b,ws=>({kind:'standstill',action:'confirm_standstill',target:entry(proposal),standstill:standstillEventMetadata(ws,proposal)}));
  assert.equal(standstillState((await read(a)).workspace,proposal.id).state,'confirmed');
  assert.equal((await list(a)).items[0].route.view,'dialogue');
  // A client with the questionnaire catalog can open both maps until a newer
  // inquiry is present. Check both incoming changes and retained versions.
  await read(a,200,{headers:beforeChecks});
  const example=await prepare(a,t,{...question('Which produce?'),interaction:{mode:'inquiry',options:['example']}});
  await post(a,'workspace',example,409,{method:'PUT',headers:beforeChecks});
  without(await read(b,200,{headers:beforeChecks}),item(example).id);
  await put(a,example);
  const revised=await read(a);
  const revisionBatch=changes(revised,ws=>{
    const i=ws.discussions.findIndex(r=>r.id===item(example).id);
    ws.discussions[i]=makeDiscussion(ws,{...question('What counts as local?'),comparisonId:t.id,
      interaction:{mode:'inquiry',options:['term']}},a.membershipId,ws.discussions[i]);
  });
  await put(a,{changes:revisionBatch,discussionAudience:example.discussionAudience});
  const historyOnly=(await read(b)).workspace.discussions.find(r=>r.id===item(example).id);
  assert.equal(historyOnly.interaction.version,4);assert.equal(historyOnly.history[0].interaction.version,8);
  await read(b,409,{headers:beforeChecks});
  await post(b,'activity/open',{id:notice.id},409,{headers:beforeChecks});
  await post(a,'comparisons',pair,409,{headers:beforeChecks});
  await post(a,'workspace',await prepare(a,t,question('Another question')),409,{method:'PUT',headers:beforeChecks});
  const check=await send(a,{...question('You prefer local fruit all year.'),interaction:{mode:'inquiry',options:['understanding']}});
  const checkNotice=(await list(b)).items.find(r=>r.route.entry===check.id);
  const received=await open(b,checkNotice.id);
  assert.equal(received.item.body,check.body);
  assert.equal(received.workspaceEnvelope.workspace.discussions.find(d=>d.id===check.id).interaction.recipientId,b.membershipId);
  const correction=await send(b,{...answer(theirs),target:entry(check),body:'Only when in season.',
    interaction:{mode:'inquiry',options:['partly_accurate'],reference:theirs}});
  const responseNotice=(await list(a)).items.find(r=>r.route.entry===correction.id);
  const feedback=await open(a,responseNotice.id);
  const visibleCorrection=feedback.workspaceEnvelope.workspace.discussions.find(d=>d.id===correction.id);
  assert.equal(visibleCorrection.authorId,b.membershipId);
  assert.equal(visibleCorrection.interaction.recipientId,a.membershipId);
  assert.equal(visibleCorrection.sourceSnapshots[0].wording.body,check.body);
  assert.equal(feedback.item.body,correction.body);
  await open(c,checkNotice.id,404);
  await open(other,responseNotice.id,404);
  without(await read(c,200,{headers:beforeChecks}),t.id,check.body,correction.id,correction.body);
  without(await read(other,200,{headers:beforeChecks}),t.id,check.body,correction.id,correction.body);
  assert.deepEqual((await list(c)).items,[]);
  await visibility(b,theirs,'private');
  without(await read(a),t.id,added.nodeId,q.body);
  without(await read(a,200,{headers:beforeChecks}),t.id,check.body,correction.body);
  await open(a,replies.items[0].id,404);
  assert.deepEqual((await list(b)).items,[]);
  await visibility(b,theirs,'shared');
  await store.block(owner.id,guest.id,true);
  without(await read(b),t.id,q.body);
  for(const member of [a,b])without(await read(member,200,{headers:beforeChecks}),t.id,check.body,correction.body);
  await open(a,responseNotice.id,404);
  assert.deepEqual((await list(a)).items,[]);
  await open(b,notice.id,404);
  await store.block(owner.id,guest.id,false);
  for(const member of [a,b]){
    const restored=await list(member);
    assert.equal(restored.unreadCount,0);
    assert(restored.items.length>0&&restored.items.every(e=>e.suppressed));
  }
  // Paginate only the intended recipient's eligible items. A bulk read is
  // bound to the displayed page, even if another question arrives meanwhile.
  const view=await read(a);
  const many=changes(view,ws=>{
    for(let n=1;n<=51;n++)ws.discussions.push(makeDiscussion(ws,
      {...question('Seasonal example '+n),comparisonId:t.id},a.membershipId));
  });
  await put(a,{changes:many,discussionAudience:{[t.id]:{visibility:'shared',revision:revision(view,mine.mapId)}}});
  const first=await list(b,{filter:'unread'});
  assert.equal(first.items.length,50);assert.equal(first.unreadCount,51);assert(first.nextCursor);
  const last=await list(b,{filter:'unread',cursor:first.nextCursor});
  assert.equal(last.items.length,1);assert.equal(last.nextCursor,null);
  assert.equal(new Set([...first.items,...last.items].map(e=>e.id)).size,51);
  await list(other,{filter:'unread',cursor:first.nextCursor},400);
  await send(a,question('Arrived after the page opened'));
  await post(b,'activity/read',{ids:first.items.map(e=>e.id),snapshotToken:first.snapshotToken,read:true});
  assert.equal((await list(b)).unreadCount,2);
  assert.equal((await list(c)).unreadCount,0);
  await command(owner,'remove',{...scope(a),...target(b)});
  await list(b,{},404);
  without(await read(a),t.id,q.body);
  const rejoined=await admit(a,guest);
  assert.notEqual(rejoined.membershipId,b.membershipId);
  await open(rejoined,notice.id,404);
  assert.deepEqual((await list(rejoined)).items,[]);
  without(await read(rejoined),theirs.mapId,t.id,dispute.id);
  console.log('Community conversations passed for private saves, two-person delivery, Activity, replies, disputes, understanding checks, legacy clients, withdrawal, blocks and readmission.');
}finally{await db.close();}
