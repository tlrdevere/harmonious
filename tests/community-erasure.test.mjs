// The Worker sets up fictional accounts, memberships, records and alerts.
// Only the owner of this disposable PGlite fixture rehearses account closure.
import assert from 'node:assert/strict';
import {handleAccountAPI,accountWorkspace} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {eraseAccount} from './account-erasure-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {accountChanges,accountKey,ownedAccountRecords,DELETED_SOURCE_NAME} from '../dist/account-model.mjs';
import {createOwnedMap,endorseNodes,synchronizeIdeas,transferNodes} from '../dist/adoption.mjs';
import {validateWorkspace} from '../dist/workspace.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {PILOT_VERSION,startQuestionnaire,saveQuestionnaireDraft} from '../dist/questionnaire-model.mjs';

const {db,env,owner,guest,third,outsider,store,auth,command:facilitate}=await membershipFixture();
const capabilities='community-membership-v1,community-workspace-v1,community-questionnaire-v1,community-conversations-v1,community-safety-v1';
async function api(person,path,body,status=200,method=body?'POST':'GET',config=env){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities}
  }),config,{store,auth:auth(person)});
  const result=await response.json();
  assert.equal(response.status,status,[method,path,result.error].join(' '));
  return result;
}
const command=(person,action,input)=>api(person,'/'+action,{actorId:person.id,...input});
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const scope=g=>({communityId:g.communityId,...access(g)});
const target=g=>({targetId:g.membershipId,targetRevision:g.permissionRevision});
async function current(person,communityId){
  const {communities}=await api(person,'');
  return {person,communityId,...access(communities.find(g=>g.id===communityId))};
}
async function create(person,name){
  const {communityId}=await command(person,'create',{name,purpose:'Compare maps',requestId:crypto.randomUUID()});
  return current(person,communityId);
}
const invite=(g,email)=>command(g.person,'invite',{...scope(g),email});
async function join(g,person){
  const {code}=await invite(g,person.email);
  const {invitationId}=await command(person,'preview',{code});
  await command(person,'join',{code,invitationId});
  return current(person,g.communityId);
}
const get=(g,path='workspace',status)=>api(g.person,'/'+g.communityId+'/'+path+'?'+new URLSearchParams(access(g)),null,status);
const post=(g,path,input,status)=>api(g.person,'/'+g.communityId+'/'+path,{...access(g),...input},status);
const put=(g,changes,extra,status)=>api(g.person,'/'+g.communityId+'/workspace',{...access(g),changes,...extra},status,'PUT');
const revision=(view,id)=>view.revisions[accountKey('map',id)];
const ownMap=(ws,g)=>ws.maps.find(m=>m.ownerId===g.membershipId);
async function changes(g,mutate){
  const {workspace,ownedKeys,revisions,actor}=await get(g);
  const own=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const before=new Map(own().map(r=>[accountKey(r.kind,r.id),structuredClone(r.value)]));
  mutate(workspace,actor);
  for(const map of workspace.maps)if(map.ownerId===actor.id)synchronizeIdeas(workspace,map);
  validateWorkspace(workspace);
  return accountChanges(own(),before,revisions);
}
async function build(g,...titles){
  let map;
  await put(g,await changes(g,(ws,actor)=>{
    map=createOwnedMap(ws,{ownerId:actor.id,name:'Local ideas'});
    map.visibility='private';
    for(const title of titles)addNode(ws,actor,title);
  }));
  await post(g,'sharing',{mapId:map.id,visibility:'shared',expectedRevision:1});
  return map;
}
const ordinary=map=>map.nodes.filter(n=>n.parent!==null);
async function ask(g,mine,theirs,body){
  const {comparisonThread:t}=await post(g,'comparisons',{aMapId:mine.id,bMapId:theirs.id});
  const target={type:'node',mapId:theirs.id,nodeId:ordinary(theirs)[0].id};
  const input={kind:'interaction',action:'request_explanation',target,body,comparisonId:t.id,interaction:{mode:'inquiry',options:[]}};
  const audience={visibility:'shared',revision:revision(await get(g),mine.id)};
  await put(g,await changes(g,ws=>ws.discussions.push(makeDiscussion(ws,input,g.membershipId))),{discussionAudience:{[t.id]:audience}});
  await post(g,'activity/mute',{comparisonId:t.id,muted:true});
  return t.id;
}
const rows=async(sql,...args)=>(await db.query(sql,args)).rows;
const close=()=>eraseAccount(db,owner.id,{person:owner,env});
const copied='A nearby room',linked='An outdoor meeting space',privateEdit='New private wording';
const removedQuestion='Which day works for you?',survivingQuestion='Which location is accessible?';
const note='Retained draft answer';
try{
  env.COMMUNITY_CREATOR_IDS=[owner.id,guest.id].join(',');
  await facilitate(third,'grant',{participantId:owner.id,expectedVersion:0,attested:true});
  const first=await create(owner,'Oak Street'),next=await join(first,guest);
  const neighbor=await join(first,third),former=await join(first,outsider);
  await command(owner,'offer',{...scope(first),...target(next)});
  const {transfer}=await command(guest,'detail',scope(next));
  await command(guest,'accept-transfer',{...scope(next),transferId:transfer.id});
  const oak=await current(guest,first.communityId),author=await current(owner,first.communityId);
  const source=await build(author,copied,linked,'Never copied');
  const recipient=await build(oak,'Still mine'),unrelated=await build(neighbor,'Accessibility matters');
  const dormant=await build(former,'Other retained work');
  const [copyNode,linkNode]=ordinary(source);
  // A linked placement can pass through a map before being incorporated
  // elsewhere. Erasing that middle map must preserve the original author's
  // own idea as well as the final recipient's exact wording.
  let middle;
  await put(author,await changes(author,ws=>{
    middle=transferNodes(ws,{sourceMapId:unrelated.id,nodeIds:[ordinary(unrelated)[0].id],
      targetMapId:source.id,mode:'linked'}).added[0];
  }));
  for(const [group,map] of [[oak,recipient],[former,dormant]]){
    await put(group,await changes(group,ws=>{
      const input={sourceMapId:source.id,targetMapId:map.id};
      transferNodes(ws,{...input,nodeIds:[copyNode.id],mode:'copy'});
      endorseNodes(ws,{...input,participantId:group.membershipId,nodeIds:[linkNode.id],anchorId:linkNode.id}).method='authenticated';
      transferNodes(ws,{...input,nodeIds:[middle],mode:'linked'});
    }));
  }
  await command(guest,'remove',{...scope(oak),...target(former)});
  const oldPair=await ask(oak,recipient,source,removedQuestion);
  const outgoing='How could I help?';
  assert.equal(await ask(author,source,recipient,outgoing),oldPair);
  const oldNotice=(await get(oak,'activity')).items.find(item=>item.body===outgoing);
  assert(oldNotice);
  const keptPair=await ask(neighbor,unrelated,recipient,survivingQuestion);
  await post(author,'sharing',{mapId:source.id,visibility:'private',expectedRevision:revision(await get(author),source.id)});
  await put(author,await changes(author,ws=>{ordinary(ownMap(ws,author))[1].title=privateEdit;}));
  const stale=await changes(oak,ws=>{ownMap(ws,oak).name='Old copy';});

  // Unaccepted transfers cannot become ownership on closure. Another
  // member's work remains theirs in the archived group.
  const river=await create(owner,'River Club'),peer=await join(river,third);
  const keptMap=await build(peer,'Personal notes for the river');
  await command(owner,'offer',{...scope(river),...target(peer)});
  await invite(river,outsider.email);
  await store.block(owner.id,outsider.id,true);
  await store.block(owner.id,outsider.id,false);
  const hills=await create(guest,'Hills'),old=await join(hills,owner);
  await post(hills,'questionnaire',{version:PILOT_VERSION,enabled:true,expectedRevision:0});
  await put(old,await changes(old,(ws,actor)=>{
    const map=createOwnedMap(ws,{name:'Private answers',ownerId:actor.id});
    map.visibility='private';
    saveQuestionnaireDraft(startQuestionnaire(map),{2:{note}});
  }),{questionnaireRevision:1});
  await command(owner,'leave',scope(old));
  const retained=g=>command(g.person,'retained/open',{membershipId:g.membershipId});
  assert(JSON.stringify(await retained(old)).includes(note));
  const previous=await retained(former);
  assert(!JSON.stringify(previous).includes(linked));
  const incoming=await invite(hills,owner.email),untouched=await invite(hills,outsider.email);
  await api(owner,'/moderation/inspect',{actorId:owner.id,communityId:oak.communityId,mapId:recipient.id},200,'POST',
    {...env,TEST_ACCOUNT_ADMIN_ID:owner.id,MODERATION_ADMIN_ID:owner.id});

  // Include raw rows in these assertions. A projection that merely hides
  // inaccessible data cannot satisfy an erasure rehearsal.
  const tables=(await rows("select tablename from pg_tables where schemaname='public' and tablename like 'harmonious_%' order by tablename")).map(t=>t.tablename);
  async function snapshot(){
    await db.exec('reset role');
    const data={};
    try{
      for(const table of tables)data[table]=await rows('select * from public."'+table+'" t order by to_jsonb(t)::text');
      return data;
    }finally{await db.exec('set role service_role');}
  }
  const before=await snapshot();
  const hidden=[owner.id,owner.name,author.membershipId,old.membershipId,river.membershipId,
    source.id,middle,...ordinary(source).flatMap(n=>[n.id,n.ideaId]),oldPair,removedQuestion,outgoing,privateEdit,'Never copied',note,incoming.id];
  const serialize=data=>JSON.stringify(data,(_,v)=>typeof v==='bigint'?v.toString():v);
  const original=serialize(before);
  for(const value of hidden)assert(original.includes(value),'Missing fixture value '+value);
  assert(before.harmonious_community_audit.some(a=>a.actor_id===owner.id&&a.action==='moderation-inspect'));
  assert.equal(before.harmonious_community_cutoffs.length,1);
  assert(before.harmonious_community_events.some(e=>e.comparison_id===oldPair));
  assert(before.harmonious_community_mutes.some(m=>m.comparison_id===oldPair));
  assert(before.harmonious_facilitation_grants.length);
  await db.exec('reset role; create table erasure_hold (id uuid references auth.users(id))');
  await db.query('insert into erasure_hold values ($1)',[owner.id]);
  await db.exec('set role service_role');
  await assert.rejects(close,e=>e.code==='23503'&&e.table==='erasure_hold');
  assert.deepEqual(await snapshot(),before);
  await db.exec('reset role; drop table erasure_hold; set role service_role');
  assert.equal(await close(),true);
  const after=await snapshot();
  const remaining=serialize(after);
  for(const value of hidden)assert(!remaining.includes(value),'Erased data left in storage '+value);
  assert.equal(after.harmonious_facilitation_grants.length,0);
  assert.deepEqual(after.harmonious_community_cutoffs,[]);
  assert.deepEqual(after.harmonious_community_transfers,[]);
  assert(after.harmonious_community_invitations.some(i=>i.id===untouched.id&&i.status==='pending'));
  assert(after.harmonious_communities.some(c=>c.id===river.communityId&&c.status==='archived'&&!c.create_key));
  assert(!after.harmonious_community_memberships.some(m=>m.community_id===river.communityId&&!m.ended_at));
  assert(after.harmonious_community_records.some(r=>r.id===keptMap.id&&r.membership_id===peer.membershipId));
  assert.equal((await command(guest,'detail',scope(oak))).role,'owner');
  await get(peer,'workspace',404);
  await get(author,'workspace',404);
  await post(oak,'activity/open',{id:oldNotice.id},404);
  await api(owner,'/retained/open',{actorId:owner.id,membershipId:old.membershipId},404);
  await assert.rejects(()=>accountWorkspace(store,owner),e=>e.status===403);
  await put(oak,stale,{},409);
  assert.equal(await close(),false);
  assert.deepEqual(await snapshot(),after);

  const ws=(await get(oak)).workspace;
  validateWorkspace(ws);
  assert.deepEqual(ws.comparisonThreads.map(t=>t.id),[keptPair]);
  assert.deepEqual(ws.discussions.map(d=>d.body),[survivingQuestion]);
  assert.deepEqual((await get(oak,'activity')).items.map(i=>i.body),[survivingQuestion]);
  assert.deepEqual((await get(neighbor,'activity')).mutedComparisons,[keptPair]);
  assert.deepEqual(ws.endorsements,[]);
  assert.equal(DELETED_SOURCE_NAME,'[Deleted User]');
  const kept=[copied,linked,ordinary(unrelated)[0].title];
  assert(JSON.stringify(await retained(peer)).includes('Personal notes for the river'));
  const keptWork=await retained(former);
  for(const title of kept)assert(keptWork.maps[0].nodes.some(n=>n.title===title&&n.deletedSource));
  await api(outsider,'/retained/delete',{actorId:outsider.id,membershipId:former.membershipId,revision:previous.revision},409);
  assert.deepEqual(ownMap(ws,neighbor),{...unrelated,visibility:'shared'});
  for(const id of [recipient.id,dormant.id]){
    const map=after.harmonious_community_records.find(r=>r.id===id).content;
    for(const title of kept){
      const node=map.nodes.find(n=>n.title===title);
      assert(node.deletedSource===true&&!node.copiedFrom&&node.reuseMode==='adapted');
      assert(after.harmonious_community_records.some(r=>r.id===node.ideaId&&r.membership_id===map.ownerId));
    }
  }
  await put(oak,await changes(oak,ws=>{ordinary(ownMap(ws,oak))[0].deletedSource=true;}),{},403);
  await put(oak,await changes(oak,ws=>{delete ordinary(ownMap(ws,oak))[1].deletedSource;}),{},403);
  await put(oak,await changes(oak,ws=>{
    for(const n of ordinary(ownMap(ws,oak)))if(n.deletedSource)n.title+=' edited';
  }));
  const edited=ownMap((await get(oak)).workspace,oak);
  for(const title of kept)assert(edited.nodes.some(n=>n.title===title+' edited'&&n.deletedSource));
}finally{await db.close();}
console.log('Community erasure passed for accepted and pending succession, retained drafts, both sides of a conversation, editable copies, independent work, rollback and retry.');
