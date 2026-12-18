import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,endorseNodes,synchronizeIdeas} from '../dist/adoption.mjs';
import {newId,validateWorkspace} from '../dist/workspace.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {makeDefinition} from '../dist/definitions.mjs';
import {PILOT_VERSION,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {LOCAL_VERSION,QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';

const {db,env,owner,guest,third,outsider,store,auth}=await membershipFixture();
const pilotOnly='community-workspace-v1,community-membership-v1,community-questionnaire-v1,community-conversations-v1,community-safety-v1';
const capabilities=pilotOnly+','+QUESTIONNAIRE_CATALOG_CAPABILITY;
async function request(person,path,body,status=200,{method=body?'POST':'GET',headers,backend=store,config=env}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+(path?'/'+path:''),{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities,...headers}
  }),config,{store:backend,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,status,[person.name,path,data.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const command=(person,action,input,status,opts)=>request(person,action,{actorId:person.id,...input},status,opts);
const list=p=>command(p,'retained/list',{});
const open=(p,membershipId,status,opts)=>command(p,'retained/open',{membershipId},status,opts);
const erase=(p,{membershipId,revision},status)=>command(p,'retained/delete',{membershipId,revision},status);
const access=g=>({membershipId:g.membershipId,permissionRevision:1});
const scope=g=>({communityId:g.communityId,...access(g)});
const route=(g,part)=>g.communityId+'/'+part;
const read=(g,status)=>request(g.person,route(g,'workspace?'+new URLSearchParams(access(g))),null,status);
const post=(g,part,input,status)=>request(g.person,route(g,part),{...access(g),...input},status);
const put=(g,input)=>request(g.person,route(g,'workspace'),{...access(g),...input},200,{method:'PUT'});
const legacy=(g,title)=>request(g.person,route(g,'maps'),{...access(g),changes:[
  {action:'create',requestId:crypto.randomUUID(),name:'My early map',nodes:[{frame:'goal',title}]}
]},200,{method:'PUT',headers:{'X-Harmonious-Capabilities':'community-maps-v1'}});
const without=(envelope,...labels)=>labels.forEach(s=>assert(!JSON.stringify(envelope).includes(s),'Unexpected disclosure '+s));
async function member(person,communityId){
  const {communities}=await request(person,'',null,200);
  return {person,communityId,membershipId:communities.find(c=>c.id===communityId).membershipId};
}
async function join(group,person){
  const {code}=await command(owner,'invite',{...scope(group),email:person.email});
  const {invitationId}=await command(person,'preview',{code});
  await command(person,'join',{code,invitationId});
  return member(person,group.communityId);
}
async function edit(g,fn,params={}){
  const {workspace,actor,ownedKeys,revisions}=await read(g);
  const own=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const baseline=new Map(own().map(r=>[accountKey(r.kind,r.id),structuredClone(r.value)]));
  const output=fn(workspace,actor.id);
  for(const m of workspace.maps)if(m.ownerId===actor.id)synchronizeIdeas(workspace,m);
  validateWorkspace(workspace);
  await put(g,{...params,changes:accountChanges(own(),baseline,revisions)});
  return output;
}
function make(ws,ownerId,name,fromMapId){
  const m=createOwnedMap(ws,{ownerId,name,fromMapId});
  m.visibility='private';
  return m;
}
function add(m,title,parent='status'){
  const n=createChildStatement(m.nodes,parent,newId('node')).node;
  n.title=title;m.nodes.push(n);return n;
}
async function publish(g,name,title){
  const target=await edit(g,(ws,id)=>{
    const m=make(ws,id,name),n=add(m,title);
    n.sourceUrl='https://citation.example.test';
    return {type:'node',mapId:m.id,nodeId:n.id};
  });
  await post(g,'sharing',{mapId:target.mapId,visibility:'shared',expectedRevision:1});
  return target;
}
async function ask(g,own,target,body){
  const {comparisonThread}=await post(g,'comparisons',{aMapId:own.mapId,bMapId:target.mapId});
  await edit(g,(ws,id)=>ws.discussions.push(makeDiscussion(ws,{kind:'interaction',comparisonId:comparisonThread.id,
    action:'request_explanation',target,body,interaction:{mode:'inquiry',options:[]}},id)),
    {discussionAudience:{[comparisonThread.id]:{visibility:'shared',revision:2}}});
  return comparisonThread.id;
}
const alerts=g=>request(g.person,route(g,'activity?'+new URLSearchParams(access(g))));
function place(ws,id,target,title){
  const m=make(ws,id,title);
  const sign=endorseNodes(ws,{participantId:id,sourceMapId:target.mapId,nodeIds:[target.nodeId],
    anchorId:target.nodeId,targetMapId:m.id});
  sign.method='authenticated';
  return m;
}

// Count what a proposed policy would cover without modifying the fixture or
// changing the clock. Only the first membership end closes a pair. A block
// or withdrawal alone must never start this clock. Keep the creator audit
// entry because the account-closure rehearsal still depends on it.
async function projectedCounts(communityId,days){
  const {rows:[counts]}=await db.query(`
    with horizon as (select now()+$2::int*interval '1 day' as at),
    due as (
      select t.id
      from harmonious_community_records t
      join harmonious_community_memberships m on m.community_id=t.community_id
        and t.content->'participants' ? m.id::text
      where t.community_id=$1 and t.kind='comparison_thread'
      group by t.id
      having min(m.ended_at)<=(select at from horizon)-interval '30 days'
    )
    select
      (select count(*)::int from due) as pairs,
      (select count(*)::int from harmonious_community_records
        where community_id=$1 and kind='discussion' and content->>'comparisonId' in (select id from due)) as messages,
      (select count(*)::int from harmonious_community_events
        where community_id=$1 and comparison_id in (select id from due)) as alerts,
      (select count(*)::int from harmonious_community_mutes
        where community_id=$1 and comparison_id in (select id from due)) as mutes,
      (select count(*)::int from harmonious_community_invitations
        where community_id=$1 and expires_at<=at-interval '30 days') as invitations,
      (select count(*)::int from harmonious_community_audit
        where community_id=$1 and action<>'create' and created_at<=at-interval '90 days') as actions
    from horizon`,[communityId,days]);
  return counts;
}

try{
  const before=await store.snapshot();
  const {communityId}=await command(owner,'create',{name:'Oak Street',purpose:'Test community',requestId:crypto.randomUUID()});
  const a=await member(owner,communityId),b=await join(a,guest),c=await join(a,third);
  await post(a,'questionnaire',{version:PILOT_VERSION,enabled:true,expectedRevision:0});
  const original=await publish(a,'Public map','Other member wording'),mine=await publish(b,'Own public map','My idea');
  await edit(b,(ws,id)=>{
    const draft=make(ws,id,'Private answers');
    saveQuestionnaireDraft(startQuestionnaire(draft),{2:{rating:3,note:'Only in my draft'}});
    const submitted=make(ws,id,'Submitted answers');
    submitQuestionnaire(startQuestionnaire(submitted),{6:{rating:4,note:'My principle'},4:{rating:1,note:'Another answer'}});
    ws.definitions.push(makeDefinition(ws,{type:'definition',title:'My definition',body:'Private meaning'},id));
  },{questionnaireRevision:1});
  await post(a,'questionnaire',{version:LOCAL_VERSION,enabled:true,expectedRevision:1});
  await edit(b,(ws,id)=>{
    const draft=make(ws,id,'My local draft');
    saveQuestionnaireDraft(startQuestionnaire(draft,LOCAL_VERSION),{4:{rating:5,note:'My neighborhood'}});
  },{questionnaireRevision:2});
  await post(a,'questionnaire',{version:PILOT_VERSION,enabled:false,expectedRevision:2});
  await edit(b,(ws,id)=>{
    const m=place(ws,id,original,'A linked idea');
    const link=m.nodes.at(-1),child=add(m,'My own child',link.id),extra=add(m,'My own reason',child.id);
    m.relations.push({id:newId('relation'),from:child.id,to:extra.id,type:'related',note:'Why these fit'});
    m.relations.push({id:newId('relation'),from:link.id,to:extra.id,type:'related',note:'Hidden connection note'});
    const copy=make(ws,id,'Independent copy',original.mapId);
    Object.assign(copy.nodes.find(n=>n.id==='goal'),{summary:'A goal summary',details:'Personal frame details',
      sourceTitle:'Hidden citation',sourceUrl:'https://citation.example.test/frame'});
  });
  await legacy(b,'My early goal');
  await edit(a,(ws,id)=>{
    place(ws,id,mine,'Owner linked placement');
    make(ws,id,'Owner copy',mine.mapId);
  });
  const thread=await ask(b,mine,original,'Private question');
  const notice=(await alerts(a)).items[0].id;
  assert.equal(await ask(a,original,mine,'Question in return'),thread);
  // A closed exchange can remain in storage after it vanishes from both
  // participants’ views. Verify the storage boundary, including both authors.
  const storedAuthors=async()=>new Set((await db.query(`
    select membership_id from public.harmonious_community_records
    where community_id=$1 and kind='discussion' and content->>'comparisonId'=$2
  `,[communityId,thread])).rows.map(r=>r.membership_id));
  const both=new Set([a.membershipId,b.membershipId]);
  assert.deepEqual(await storedAuthors(),both);
  await post(a,'activity/mute',{comparisonId:thread,muted:true});
  await open(guest,b.membershipId,404);
  assert.deepEqual(await list(guest),{groups:[]});
  assert.equal((await projectedCounts(communityId,365)).pairs,0,'No expiry for an active pair.');
  await command(owner,'remove',{...scope(a),targetId:b.membershipId,targetRevision:1});
  assert.deepEqual(await projectedCounts(communityId,29),{pairs:0,messages:0,alerts:0,mutes:0,invitations:0,actions:0});
  const month=await projectedCounts(communityId,31);
  assert.equal(month.pairs,1);
  assert.equal(month.messages,2);
  assert(month.alerts>0&&month.mutes>0);
  assert.equal(month.invitations,0,'Time runs from the code’s expiry, not its issue date.');
  assert.equal((await projectedCounts(communityId,38)).invitations,2);
  assert.equal((await projectedCounts(communityId,89)).actions,0);
  const later=await projectedCounts(communityId,91);
  const actions=(await db.query('select action from harmonious_community_audit where community_id=$1',[communityId])).rows;
  assert(actions.some(r=>r.action==='create')&&later.actions>0);
  assert.equal(later.actions,actions.filter(r=>r.action!=='create').length);
  await read(b,404);
  await post(a,'activity/open',{id:notice},404);
  without(await read(a),thread,'Private question','Question in return');
  assert.deepEqual(await storedAuthors(),both);
  const [group]=(await list(guest)).groups;
  assert.equal(group.membershipId,b.membershipId);
  assert.equal(group.mapCount,7);
  for(const p of [owner,third,outsider]){
    await open(p,b.membershipId,404);
    await erase(p,group,404);
  }
  await open(guest,b.membershipId,403,{headers:{'X-Harmonious-Participant':owner.id}});
  await open(guest,b.membershipId,409,{headers:{'X-Harmonious-Capabilities':'community-membership-v1'}});
  await open(guest,b.membershipId,409,{headers:{'X-Harmonious-Capabilities':pilotOnly}});
  await open(guest,b.membershipId,404,{config:{...env,COMMUNITY_MAPS:'disabled'}});
  await command(guest,'retained/open',{actorId:owner.id,membershipId:b.membershipId},409);
  await command(guest,'retained/delete',{membershipId:b.membershipId},400);
  await command(guest,'retained/open',{membershipId:b.membershipId,visibility:'shared'},400);
  await erase(guest,{...group,revision:'0'.repeat(64)},409);
  for(const status of ['draft','submitted']){
    const backend={...store,async communitySafety(...args){
      const result=await store.communitySafety(...args);
      result.records.find(r=>r.value.questionnaire?.status===status).value.questionnaire.version='other-v1';
      return result;
    }};
    await open(guest,b.membershipId,503,{backend});
  }
  const retained=await open(guest,b.membershipId);
  assert.equal(group.revision,retained.revision);
  const map=name=>retained.maps.find(m=>m.name===name);
  assert.deepEqual(map('A linked idea').nodes.map(n=>[n.title,n.depth]),[['My own child',0],['My own reason',1]]);
  assert.deepEqual(map('A linked idea').notes,['Why these fit']);
  assert.equal(map('My early map').nodes[0].title,'My early goal');
  const copy=map('Independent copy');
  assert.equal(copy.nodes.find(n=>n.frame==='status').title,'Other member wording');
  assert.equal(copy.nodes.find(n=>n.frame==='goal').summary,'A goal summary');
  assert.equal(copy.nodes.find(n=>n.frame==='goal').details,'Personal frame details');
  without(copy,'Hidden citation');
  assert.deepEqual(map('Private answers').nodes.map(n=>[n.rating,n.details]),[[3,'Only in my draft']]);
  assert.equal(map('Private answers').nodes[0].title,'Hourly workers at large companies can turn down a last-minute shift change without losing future shifts.');
  assert.equal(map('Private answers').questionnaireVersion,PILOT_VERSION);
  assert.equal(map('Submitted answers').questionnaireVersion,PILOT_VERSION);
  assert.equal(map('My local draft').questionnaireVersion,LOCAL_VERSION);
  assert.deepEqual(map('My local draft').nodes.map(n=>[n.frame,n.title,n.rating,n.details]),
    [['philosophy','People most affected by a decision deserve the strongest voice in it.',5,'My neighborhood']]);
  assert.deepEqual(map('Submitted answers').nodes.map(n=>[n.frame,n.rating,n.details]),
    [['action',1,'Another answer'],['philosophy',4,'My principle']]);
  assert.deepEqual(map('Submitted answers').nodes.map(n=>n.summary),['','']);
  assert.deepEqual(retained.definitions,[{title:'My definition',body:'Private meaning'}]);
  without(retained,thread,'Private question','Question in return',mine.nodeId,a.membershipId,c.membershipId,'citation.example.test',original.mapId,owner.email);
  const fresh=await join(a,guest);
  assert.notEqual(fresh.membershipId,b.membershipId);
  without(await read(fresh),mine.mapId,thread,'Only in my draft','Private question','My neighborhood');
  await publish(fresh,'New term','New wording');
  await erase(guest,{...group,membershipId:fresh.membershipId},404);
  await assert.rejects(db.query('select public.harmonious_community_erase_work($1,$2,false)',[communityId,b.membershipId]),
    e=>e.code==='42501');
  assert.deepEqual(await storedAuthors(),both,'Unconfirmed, stale and unauthorized requests must preserve both authors.');
  assert.deepEqual(await erase(guest,group),{ok:true});
  assert.equal((await storedAuthors()).size,0);
  const erased=await projectedCounts(communityId,91);
  for(const key of ['pairs','messages','alerts','mutes'])assert.equal(erased[key],0);
  assert.equal((await db.query(`select id from harmonious_community_records
    where community_id=$1 and kind='comparison_thread' and id=$2`,[communityId,thread])).rows.length,0);
  assert.equal((await db.query(`select id from harmonious_community_memberships
    where id=$1 and account_id=$2 and ended_at is not null`,[b.membershipId,guest.id])).rows.length,1);
  assert.equal((await db.query(`select id from harmonious_community_audit
    where actor_id=$1 and community_id=$2 and action='delete-retained'`,[guest.id,communityId])).rows.length,1);
  await erase(guest,group,404);
  await open(guest,b.membershipId,404);
  assert.deepEqual(await list(guest),{groups:[]});
  assert((await read(fresh)).workspace.maps.some(m=>m.name==='New term'));
  const after=await read(a);
  without(after,mine.mapId,mine.nodeId,thread,'Private question','Only in my draft');
  for(const title of ['Owner linked placement','Owner copy']){
    const m=after.workspace.maps.find(m=>m.name===title),n=m.nodes.at(-1);
    assert.equal(n.title,'My idea');assert.equal(n.reuseMode,'adapted');
    assert.equal(n.copiedFrom,undefined);assert.equal(n.deletedSource,undefined);
  }
  await edit(a,ws=>{ws.maps.find(m=>m.name==='Owner linked placement').nodes.at(-1).title='Independent change';});
  assert.equal((await db.query('select 1 from harmonious_community_records where membership_id=$1',[b.membershipId])).rows.length,0);
  assert.equal((await db.query('select 1 from harmonious_community_maps where membership_id=$1',[b.membershipId])).rows.length,0);
  assert.deepEqual((await db.query('select * from harmonious_community_mutes')).rows,[]);
  assert.deepEqual((await db.query('select * from harmonious_community_events')).rows,[]);
  // A new delivery cannot recycle an old recipient alert ID.
  const peer=await publish(c,'Another map','Another claim');
  await ask(c,peer,original,'New question');
  assert.notEqual((await alerts(a)).items[0].id,notice);
  await post(a,'activity/open',{id:notice},404);
  // The former member deliberately placed one shared version. Source
  // withdrawal, a new private revision and an unrelated co-sign must not
  // grant access to anything else, even when the source is erased later.
  const other=await publish(c,'Other claim','Never placed');
  await edit(fresh,(ws,id)=>{
    place(ws,id,peer,'Pinned wording');
    endorseNodes(ws,{participantId:id,sourceMapId:other.mapId,nodeIds:[other.nodeId],anchorId:other.nodeId}).method='authenticated';
  });
  await post(c,'sharing',{mapId:peer.mapId,visibility:'private',expectedRevision:2});
  await edit(c,ws=>{
    const map=ws.maps.find(m=>m.id===peer.mapId);
    map.nodes.find(n=>n.id===peer.nodeId).title='Private revision';
    add(map,'Never shared');
  });
  await command(guest,'leave',scope(fresh));
  const earlier=await open(guest,fresh.membershipId);
  assert(earlier.maps.some(m=>m.name==='New term'));
  without(earlier,'Another claim','Other claim','Never placed','Private revision','Never shared');
  await command(owner,'archive',scope(a));
  assert.equal((await open(owner,a.membershipId)).maps.length,3);
  await open(owner,c.membershipId,404);
  await erase(third,await open(third,c.membershipId));
  const latest=await open(guest,fresh.membershipId);
  assert.notEqual(latest.revision,earlier.revision);
  assert.deepEqual(latest.maps.find(m=>m.name==='Pinned wording').nodes.map(n=>n.title),['Another claim']);
  without(latest,'Other claim','Never placed','Private revision','Never shared',peer.mapId,c.membershipId);
  await erase(guest,earlier,409);
  await erase(guest,latest);
  assert.deepEqual(await store.snapshot(),before);
  console.log('Retained work passed for private drafts, independent copies, co-signs, readmission, deletion and retired alert IDs.');
}finally{await db.close();}
