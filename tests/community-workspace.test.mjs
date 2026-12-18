import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {createOwnedMap,endorseNodes,synchronizeIdeas} from '../dist/adoption.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {makeDefinition,definitionReference,definitionReferenceText} from '../dist/definitions.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {newId,validateWorkspace} from '../dist/workspace.mjs';

const {db,env,owner,guest,third,outsider,store,auth}=await membershipFixture();
const capabilities='community-workspace-v1,community-membership-v1';
async function request(person,path,status=200,{body,method=body?'POST':'GET',config=env,headers,backend=store}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities,...headers}
  }),config,{store:backend,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,status,[person?.name,method,path,data.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const command=(person,action,params)=>request(person,'communities/'+action,200,{body:{actorId:person.id,...params}});
const scope=({communityId,membershipId,permissionRevision})=>({communityId,membershipId,permissionRevision});
async function current(person,communityId){
  const {communities}=await request(person,'communities');
  const membership=communities.find(c=>c.id===communityId);
  assert(membership);
  return {person,...scope({...membership,communityId})};
}
async function create(name){
  const {communityId}=await command(owner,'create',{name,purpose:'Explore ideas together',requestId:crypto.randomUUID()});
  return current(owner,communityId);
}
async function admit(group,person){
  const {code}=await command(owner,'invite',{...scope(group),email:person.email});
  const {invitationId}=await command(person,'preview',{code});
  await command(person,'join',{code,invitationId});
  return current(person,group.communityId);
}
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const route=(actor,endpoint='workspace')=>'communities/'+actor.communityId+'/'+endpoint;
const query=actor=>route(actor)+'?'+new URLSearchParams(access(actor));
const read=(actor,status,options)=>request(actor.person,query(actor),status,options);
const save=(actor,changes,status,backend)=>request(actor.person,route(actor),status,{method:'PUT',body:{...access(actor),changes},backend});
const sharing=(actor,mapId,visibility,expectedRevision,status)=>request(actor.person,route(actor,'sharing'),status,
  {body:{...access(actor),mapId,visibility,expectedRevision}});
const version=(view,mapId)=>view.revisions[accountKey('map',mapId)];
const findMap=(view,id)=>view.workspace.maps.find(m=>m.id===id);
const without=(data,...labels)=>{
  const body=JSON.stringify(data);
  for(const label of labels)assert(!body.includes(label),'Unexpected disclosure of '+label);
};
const records=async()=>(await db.query('select * from harmonious_community_records order by community_id,kind,id')).rows;
const activity=async()=>(await db.query('select * from harmonious_activity_events order by id')).rows;
async function denyDatabase(actor,batch){
  const {revision}=await store.communitySnapshot(actor.person.id,actor);
  await assert.rejects(store.saveCommunityWorkspace(actor.person.id,actor,revision,batch),e=>e.status===403);
}
function changes(view,edit){
  const {workspace,actor,ownedKeys,revisions}=view;
  const own=ws=>ownedAccountRecords(ws,actor.id,ownedKeys);
  const baseline=new Map(own(workspace).map(r=>[accountKey(r.kind,r.id),r.value]));
  const candidate=structuredClone(workspace);
  edit(candidate,actor);
  for(const m of candidate.maps)if(m.ownerId===actor.id)synchronizeIdeas(candidate,m);
  validateWorkspace(candidate);
  return accountChanges(own(candidate),baseline,revisions);
}
const makeMap=(workspace,actor,name,fromMapId)=>{
  const map=createOwnedMap(workspace,{name,ownerId:actor.id,fromMapId});
  map.visibility='private';
  return map;
};

try{
  const beta=await store.snapshot(),beforeEvents=await activity();
  const betaMap=beta.records.find(r=>r.kind==='map'&&r.ownerId===owner.id);
  const oak=await create('Oak Street'),river=await create('River Club');
  const b=await admit(oak,guest),other=await admit(river,guest),c=await admit(oak,third);
  const empty=await read(oak);
  assert.deepEqual(empty.actor,{id:oak.membershipId,name:owner.name});
  assert.deepEqual(empty.workspace.participants,[empty.actor]);
  assert.deepEqual(empty.workspace.maps,[]);
  without(empty,betaMap.id,owner.id,guest.email,b.membershipId,c.membershipId,river.communityId);

  // Session, client and explicit membership checks run before scoped access.
  await read({...oak,person:null},401);
  await read({...oak,person:{...owner,testAccount:true}},403);
  await read(oak,404,{config:{...env,COMMUNITY_MAPS:'disabled'}});
  await read(oak,409,{headers:{'X-Harmonious-Capabilities':'community-membership-v1'}});
  for(const key of ['X-Harmonious-Participant','X-Harmonious-Grant-Version'])await read(oak,403,{headers:{[key]:guest.id}});
  const hidden=await read({...oak,person:outsider},404);
  assert.deepEqual(await read({...oak,communityId:crypto.randomUUID()},404),hidden);
  assert.deepEqual(await read({...oak,communityId:river.communityId},404),hidden);
  await request(owner,route(oak),400);
  await request(owner,query(oak)+'&membershipId='+oak.membershipId,400);
  await request(owner,query(oak)+'&actorId='+owner.id,400);
  await request(owner,query(oak),400,{method:'PUT',body:{...access(oak),changes:[]}});
  await request(owner,route(oak,'sharing'),405);
  await request(owner,route(oak),403,{method:'PUT',body:access(oak),headers:{origin:'https://elsewhere.example'}});
  await request(owner,route(oak),400,{method:'PUT',body:{...access(oak),changes:[],ownerId:owner.id}});
  await save(oak,[],400);
  await save(oak,[null],400);

  // Same label in all three spaces. No one sees a draft, even the owner
  // of a group. The Worker validates a complete, atomic account-shaped batch.
  const name=betaMap.value.name;
  let oakMap,oakNode,riverMap,riverNode,definition;
  const first=changes(empty,(ws,actor)=>{
    oakMap=makeMap(ws,actor,name);
    oakNode=addNode(ws,actor,'Private Oak wording');
    definition=makeDefinition(ws,{type:'principle',title:'Fairness',body:'Private Oak principle'},actor.id);
    ws.definitions.push(definition);
  });
  const remote=changes(await read(river),(ws,actor)=>{
    riverMap=makeMap(ws,actor,name);
    riverNode=addNode(ws,actor,'River wording');
  });
  assert.equal(new Set([oakMap.id,riverMap.id,betaMap.id]).size,3);
  const publish=structuredClone(first);
  publish.find(r=>r.kind==='map').value.visibility='shared';
  // The second save check belongs only to an original private map and its
  // ideas. Never trust a browser-supplied digest. A partial first page,
  // dependent edit or old schema must use the existing strict operation.
  const privateBatch=first.filter(c=>c.kind!=='definition');
  const proof=await store.communitySnapshot(owner.id,oak,privateBatch);
  assert.match(proof.privateWitness,/^[0-9a-f]{64}$/);
  without(empty,'privateWitness',proof.privateWitness);
  await request(owner,route(oak),400,{method:'PUT',body:{
    ...access(oak),changes:privateBatch,privateWitness:proof.privateWitness
  }});
  for(const input of [[],first,publish,remote]){
    assert.equal((await store.communitySnapshot(owner.id,oak,input)).privateWitness,undefined);
  }
  for(const field of ['questionnaire','philosophyNodes']){
    const altered=structuredClone(privateBatch);
    altered.find(c=>c.kind==='map').value[field]=field==='questionnaire'?{}:[];
    assert.equal((await store.communitySnapshot(owner.id,oak,altered)).privateWitness,undefined);
  }
  for(const patch of [{reuseMode:'linked'},{copiedFrom:{mapId:'other'}}]){
    const altered=structuredClone(privateBatch);
    Object.assign(altered.find(c=>c.kind==='map').value.nodes.at(-1),patch);
    assert.equal((await store.communitySnapshot(owner.id,oak,altered)).privateWitness,undefined);
  }
  await save(oak,publish,403);
  await denyDatabase(oak,publish);
  await save({...oak,communityId:river.communityId},first,404);
  assert.deepEqual(await records(),[]);
  const receipt=await save(oak,first);
  assert.equal(version(receipt,oakMap.id),1);
  assert.equal((await save(oak,first)).replayed,true);
  const complete=await store.communitySnapshot(owner.id,oak);
  assert(complete.records.length>1);
  assert.equal((await store.communitySnapshot(owner.id,oak,privateBatch,1)).privateWitness,undefined);
  // A valid witness for an older set of maps cannot conceal an intervening edit.
  await assert.rejects(store.saveCommunityWorkspace(owner.id,oak,proof.revision,privateBatch,proof.privateWitness),
    e=>e.status===409&&e.snapshotChanged===true);
  assert.equal(version(await read(oak),oakMap.id),1);
  assert.deepEqual(await store.communitySnapshot(owner.id,oak,[],1),complete);
  for(const alteration of [{communityId:river.communityId},{membershipId:b.membershipId},{permissionRevision:99}]){
    const backend={communitySnapshot:async()=>({...complete,...alteration})};
    assert.deepEqual(await read(oak,404,{backend}),hidden);
  }
  await save(river,remote);
  const initial=await read(oak);
  for(const id of [betaMap.id,riverMap.id]){
    const collision=changes(initial,(ws,actor)=>{makeMap(ws,actor,'Duplicate identity').id=id;});
    await save(oak,collision,403);
  }
  assert.equal(findMap(initial,oakMap.id).visibility,'private');
  without(initial,riverMap.id,riverNode.title,betaMap.id);
  assert.deepEqual((await read(b)).workspace.maps,[]);
  // Call the SQL transaction directly too. It must reject an edit mixed
  // with publication, and a private link fabricated from known IDs.
  const mixed=changes(initial,ws=>{Object.assign(ws.maps[0],{name:'Surprise',visibility:'shared'});});
  await denyDatabase(oak,mixed);
  const forged=changes(await read(b),(ws,actor)=>{
    makeMap(ws,actor,'Fabricated link');
    addNode(ws,actor);
  });
  const link=forged.find(r=>r.kind==='map');
  Object.assign(link.value.nodes.at(-1),{ideaId:oakNode.ideaId,ideaVersion:1,reuseMode:'linked',
    copiedFrom:{mapId:oakMap.id,nodeId:oakNode.id,ideaId:oakNode.ideaId,version:1}});
  await denyDatabase(b,[link]);
  assert.deepEqual((await read(b)).workspace.maps,[]);
  await sharing(oak,oakMap.id,'public',1,400);
  await request(owner,route(oak,'sharing'),400,{body:{
    ...access(oak),mapId:oakMap.id,visibility:'shared',expectedRevision:1,changes:first
  }});
  await sharing(river,oakMap.id,'shared',1,404);

  const edit=changes(initial,ws=>{
    const map=ws.maps[0];
    map.nodes.find(n=>n.id===oakNode.id).title='Shared Oak wording';
    map.revision++;
  });
  const stale=changes(initial,ws=>{ws.maps[0].name='Outdated tab';});
  await save(oak,edit);
  await save(oak,stale,409);
  await sharing(oak,oakMap.id,'shared',1,409);
  const privateTab=await read(oak);
  await sharing(oak,oakMap.id,'shared',2);
  assert.equal((await sharing(oak,oakMap.id,'shared',2)).replayed,true);
  await sharing(oak,oakMap.id,'shared',3,409);
  await sharing(river,riverMap.id,'shared',1);
  const shared=await read(b),source=findMap(shared,oakMap.id);
  assert.equal(source.visibility,'shared');
  assert.equal(source.nodes.find(n=>n.id===oakNode.id).title,'Shared Oak wording');
  without(shared,riverMap.id,riverNode.title,betaMap.id,definition.id,'Private Oak principle','Private Oak wording',c.membershipId);
  assert.deepEqual((await read(other)).workspace.maps.map(m=>m.id),[riverMap.id]);
  without(await read(other),oakMap.id,oakNode.id,oakNode.ideaId);
  await save(oak,changes(await read(oak),ws=>{ws.maps[0].visibility='private';}),403);
  await save(b,[{kind:'map',id:source.id,expectedRevision:3,value:{...source,name:'Stolen'}}],403);
  await sharing(b,source.id,'private',3,404);

  // A Philosophy attachment shares one chosen version with the source.
  // Neither later revisions nor the author's other entries follow it.
  let attached,context;
  const attachView=await read(oak);
  const attach=changes(attachView,(ws,actor)=>{
    attached=makeDefinition(ws,{type:'definition',title:'Access',body:'A chance to participate.'},actor.id);
    ws.definitions.push(attached);
    const refs=[definitionReference(attached)];
    context=makeDiscussion(ws,{kind:'context',action:'context',target:{type:'node',mapId:source.id,nodeId:oakNode.id},
      definitionRefs:refs,body:definitionReferenceText(refs)},actor.id);
    ws.discussions.push(context);
  });
  await save(oak,attach,403);
  await denyDatabase(oak,attach);
  // Another tab shared this map after the author opened the private form.
  // Neither the entry nor the attachment can slip into the new audience.
  await save(oak,[...attach,{kind:'map',id:source.id,value:findMap(privateTab,source.id),
    expectedRevision:version(privateTab,source.id)}],409);
  without(await read(b),context.id,attached.id,attached.versions[0].body);
  without(await read(oak),context.id,attached.id);
  attach.push({kind:'map',id:source.id,value:findMap(attachView,source.id),expectedRevision:version(attachView,source.id)});
  const misplaced=structuredClone(attach);
  misplaced.find(r=>r.kind==='discussion').value.target.mapId=riverMap.id;
  await save(oak,misplaced,403);
  await save(oak,attach);
  assert.equal((await save(oak,attach)).replayed,true);
  assert.equal(version(await read(oak),source.id),version(attachView,source.id)+1);
  await save(oak,changes(await read(oak),(ws,actor)=>{
    const index=ws.definitions.findIndex(d=>d.id===attached.id);
    ws.definitions[index]=makeDefinition(ws,{title:'Access',body:'Private revised definition.'},actor.id,ws.definitions[index]);
  }));
  const peer=await read(b);
  assert.deepEqual(peer.workspace.definitions,[]);
  assert.deepEqual(peer.workspace.discussions.find(d=>d.id===context.id).definitionRefs,[definitionReference(attached)]);
  without(peer,'Private revised definition.',definition.id);
  without(await read(other),context.id,attached.id,attached.versions[0].body);

  // Cross-space links cannot ride along with a valid local change. Even
  // replacing just one nested ID in an otherwise valid copy fails.
  let copy;
  const copyBatch=changes(shared,(ws,actor)=>{copy=makeMap(ws,actor,'Guest independent copy',source.id);});
  const copied=copy.nodes.find(n=>n.parent!==null);
  assert.notEqual(copied.id,oakNode.id);
  assert.notEqual(copied.ideaId,oakNode.ideaId);
  const prior=await records();
  for(const forged of [{mapId:riverMap.id},{nodeId:riverNode.id},{ideaId:riverNode.ideaId},{mapId:betaMap.id}]){
    const mixed=structuredClone(copyBatch);
    Object.assign(mixed.find(r=>r.kind==='map').value.nodes.find(n=>n.id===copied.id).copiedFrom,forged);
    await save(b,mixed,403);
  }
  const foreignDef={...definition,id:newId('definition'),authorId:other.membershipId,copiedFrom:definitionReference(definition)};
  await save(other,[{kind:'definition',id:foreignDef.id,expectedRevision:0,value:foreignDef}],403);
  const injected=structuredClone(copyBatch);
  injected.find(r=>r.kind==='map').value.nodes[0].reference={mapId:riverMap.id};
  await save(b,injected,400);
  assert.deepEqual(await records(),prior);
  await save(b,copyBatch);
  assert.equal(findMap(await read(b),copy.id).visibility,'private');
  without(await read(oak),copy.id,copy.name,copied.id,copied.ideaId);

  // Co-signing with placement keeps a pinned wording identity. Peers can
  // see the co-sign but never the location on the guest's private map.
  let target,sign;
  const placement=changes(await read(b),(ws,actor)=>{
    target=makeMap(ws,actor,'Guest private placement');
    sign=endorseNodes(ws,{participantId:actor.id,sourceMapId:source.id,nodeIds:[oakNode.id],
      anchorId:oakNode.id,targetMapId:target.id});
    sign.method='authenticated';
  });
  await save(b,placement);
  const signed=await read(oak),publicSign=signed.workspace.endorsements.find(e=>e.id===sign.id);
  assert.equal(publicSign.participantId,b.membershipId);
  assert.equal(publicSign.entries[0].targetMapId,null);
  assert.equal(publicSign.entries[0].targetNodeId,null);
  without(signed,target.id,target.name,copy.id);
  const linked=target.nodes.find(n=>n.parent!==null);
  assert.equal(linked.ideaId,oakNode.ideaId);
  const mixedSign={...sign,id:newId('endorsement'),participantId:other.membershipId};
  await save(other,[{kind:'endorsement',id:mixedSign.id,value:mixedSign,expectedRevision:0}],403);

  // Hiding a source withdraws live links without deleting the guest's
  // existing work or exposing new private edits to that source.
  function withdrawn(view){
    validateWorkspace(view.workspace);
    without(view,oakMap.id,oakNode.id,sign.id,context.id,attached.id,'Private Oak wording','Later private edit');
    assert.equal(findMap(view,copy.id).nodes.find(n=>n.id===copied.id).title,'Shared Oak wording');
    assert.equal(findMap(view,target.id).nodes.find(n=>n.id===linked.id).title,'Shared Oak wording');
    assert.equal(view.workspace.endorsements.length,0);
  }
  await store.block(guest.id,owner.id,true);
  withdrawn(await read(b));
  without(await read(oak),target.id,copy.id,b.membershipId,sign.id);
  await store.block(guest.id,owner.id,false);
  const staleCopy=changes(await read(b),(ws,actor)=>makeMap(ws,actor,'Late copy',source.id));
  // Withdraw after request validation but before commit. The failed
  // generation check must cause another read and a fresh source check.
  let attempts=0;
  const concurrent={...store,async saveCommunityWorkspace(...args){
    attempts++;
    if(attempts===1)await sharing(oak,oakMap.id,'private',version(signed,oakMap.id));
    return store.saveCommunityWorkspace(...args);
  }};
  await save(b,staleCopy,403,concurrent);
  assert.equal(attempts,1);
  without(await read(b),'Late copy');
  await save(oak,changes(await read(oak),ws=>{
    const map=ws.maps[0];
    map.nodes.find(n=>n.id===oakNode.id).title='Later private edit';
    map.revision++;
  }));
  const after=await read(b);
  withdrawn(after);
  const independent=changes(after,ws=>{
    const map=ws.maps.find(m=>m.id===copy.id);
    map.nodes.find(n=>n.id===copied.id).title='My independent edit';
    map.revision++;
  });
  await save(b,independent);
  // A lost response remains retryable after hidden provenance was stripped
  // from the copy. No private source metadata may be echoed in the receipt.
  const again=await save(b,independent);
  assert.equal(again.replayed,true);
  without(again,oakMap.id,oakNode.id);
  const fork=changes(await read(b),ws=>{
    const map=ws.maps.find(m=>m.id===target.id);
    map.nodes.find(n=>n.id===linked.id).title='Adapted placement';
    map.revision++;
  });
  await save(b,fork);
  assert.equal((await save(b,fork)).replayed,true);
  without(await read(b),oakMap.id,oakNode.id);
  without(await read(oak),'My independent edit','Adapted placement');
  // Conversely a publication reviewed before a private attachment changed
  // must fail until the owner reviews that attachment too.
  const reviewed=await read(oak);
  const updateContext=changes(reviewed,(ws,actor)=>{
    const refs=[definitionReference(ws.definitions.find(d=>d.id===attached.id))];
    ws.discussions=[makeDiscussion(ws,{kind:'context',action:'context',target:context.target,
      definitionRefs:refs,body:definitionReferenceText(refs)},actor.id,ws.discussions.find(d=>d.id===context.id))];
  });
  updateContext.push({kind:'map',id:source.id,value:findMap(reviewed,source.id),expectedRevision:version(reviewed,source.id)});
  await save(oak,updateContext);
  await sharing(oak,source.id,'shared',version(reviewed,source.id),409);
  without(await read(b),source.id,context.id,'Private revised definition.');
  assert.deepEqual((await read(other)).workspace.maps.map(m=>m.id),[riverMap.id]);

  // A permission change closes the old tab. A new period of membership
  // cannot resume a prior map, access a retry or republish an old draft.
  const promote={...scope(oak),targetId:b.membershipId,targetRevision:b.permissionRevision,role:'facilitator'};
  await command(owner,'role',promote);
  await read(b,404);
  const promoted=await current(guest,oak.communityId);
  const latest=await read(promoted);
  without(latest,'Later private edit');
  const retry=changes(latest,ws=>{ws.maps.find(m=>m.id===copy.id).name='Pending guest edit';});
  await save(promoted,retry);
  await command(owner,'remove',{...scope(oak),targetId:b.membershipId,targetRevision:promoted.permissionRevision});
  await read(promoted,404);
  await save(promoted,retry,404);
  const fresh=await admit(oak,guest);
  assert.notEqual(fresh.membershipId,b.membershipId);
  const rejoined=await read(fresh);
  assert.deepEqual(rejoined.workspace.maps,[]);
  without(rejoined,copy.id,target.id,sign.id,'My independent edit','Pending guest edit');
  await save(promoted,retry,404);
  await command(owner,'archive',scope(oak));
  await read(oak,404);
  await read(fresh,404);
  assert.deepEqual((await read(other)).workspace.maps.map(m=>m.id),[riverMap.id]);
  assert.deepEqual((await store.snapshot()).records,beta.records);
  assert.deepEqual(await activity(),beforeEvents);
  console.log('Community workspace passed for named spaces, private creation, explicit sharing, copies, co-signs, blocks, revocation and fresh admission.');
}finally{await db.close();}
