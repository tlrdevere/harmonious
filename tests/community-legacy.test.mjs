import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {alice,bob,caps,fixture,organizer,outsider} from './facilitation-fixture.mjs';
import {addNode,edit} from './accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {PILOT_VERSION,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {makeDefinition} from '../dist/definitions.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {handleAccountAPI,startAccountComparison} from '../worker/account-api.mjs';

// Exercise earlier application code against the upgraded schema. Seed
// community content via SQL so no new Worker imports are needed.
const f=await fixture({throughMigration:'20261217010000_service_table_permissions.sql'});
const {store,db,env}=f;
env.MODERATION_ADMIN_ID=organizer.id;
const delegation={'X-Harmonious-Participant':alice.id,'X-Harmonious-Grant-Version':'1'};
async function request(actor,path,{body,method=body?'POST':'GET',headers,status=200}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':caps,...headers}
  }),env,{store,auth:f.auth(actor)});
  const result=await response.json();
  assert.equal(response.status,status,path+' '+(result.error||''));
  return result;
}
const asAlice=(changes,status=200)=>request(organizer,'facilitation/record',{status,body:{
  participantId:alice.id,grantVersion:1,operationId:crypto.randomUUID(),
  method:'directed',attested:true,changes
}});
async function beta(){
  const result={
    snapshot:await store.snapshot(),
    delegated:await request(organizer,'workspace',{headers:delegation}),
    menu:await request(organizer,'facilitation'),
    moderation:await request(organizer,'safety/shared',{body:{actorId:organizer.id,query:'',offset:0}})
  };
  for(const actor of [alice,bob,outsider,organizer]){
    result[actor.id]={
      scoped:await store.accountSnapshot(actor.id),
      activity:await store.activitySnapshot(actor.id,true),
      workspace:(await request(actor,'workspace')).workspace,
      inbox:await request(actor,'activity')
    };
  }
  return result;
}
async function communityRows(){
  await db.exec('reset role');
  try{
    return (await db.query(`select
      (select jsonb_agg(c order by id) from harmonious_communities c) communities,
      (select jsonb_agg(m order by id) from harmonious_community_memberships m) memberships,
      (select jsonb_agg(i order by id) from harmonious_community_invitations i) invitations,
      (select jsonb_agg(t order by id) from harmonious_community_transfers t) transfers,
      (select jsonb_agg(a order by id) from harmonious_community_audit a) audit,
      (select jsonb_agg(r order by kind,id) from harmonious_community_records r) records,
      (select jsonb_agg(q order by community_id) from harmonious_community_questionnaires q) settings,
      (select jsonb_agg(w order by id) from harmonious_community_maps w) maps`)).rows[0];
  }finally{await db.exec('set role service_role');}
}

try{
  // Keep a fictional beta exchange, unread event and active grant across the upgrade.
  const refs={};
  for(const actor of [alice,bob])await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.visibility='shared';
    refs[actor.id]={type:'node',mapId:map.id,nodeId:addNode(ws,actor,'Beta idea '+actor.name).id};
  });
  const {comparisonThread}=await startAccountComparison(store,bob.id,
    {aMapId:refs[bob.id].mapId,bMapId:refs[alice.id].mapId});
  await edit(store,bob,ws=>ws.discussions.push(makeDiscussion(ws,{
    comparisonId:comparisonThread.id,kind:'interaction',action:'request_reason',
    target:refs[alice.id],body:'A beta question',interaction:{mode:'inquiry',options:['reason']}
  },bob.id)));
  await f.command(organizer,'grant',{participantId:alice.id,expectedVersion:0,attested:true});
  const before=await beta();
  assert.equal(before[alice.id].inbox.unreadCount,1);
  assert.equal(before.delegated.actor.id,alice.id);
  assert.equal(before.moderation.items.length,2);

  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261217020000_community_maps.sql','utf8'));
  const community=crypto.randomUUID(),membership=crypto.randomUUID();
  await db.query('insert into harmonious_communities(id,name) values ($1,$2)',[community,'Only in Oak Street']);
  await db.query(`insert into harmonious_community_memberships(id,community_id,account_id,role)
    values ($1,$2,$3,'owner')`,[membership,community,outsider.id]);
  const shared=crypto.randomUUID(),privateMap=crypto.randomUUID();
  for(const [id,visibility] of [[shared,'shared'],[privateMap,'private']]){
    const content={name:'Only in Oak Street',nodes:[{id:crypto.randomUUID(),frame:'status',title:'Oak Street '+visibility}]};
    await db.query(`insert into harmonious_community_maps(id,community_id,membership_id,visibility,content)
      values ($1,$2,$3,$4,$5)`,[id,community,membership,visibility,JSON.stringify(content)]);
  }
  // Alice's personal workspace is actively delegated to the organizer.
  // Her separate community-only work must stay out of that grant.
  const aliceMembership=crypto.randomUUID(),alicePrivate=crypto.randomUUID();
  await db.query('insert into harmonious_community_memberships(id,community_id,account_id) values ($1,$2,$3)',
    [aliceMembership,community,alice.id]);
  await db.query('insert into harmonious_community_maps(id,community_id,membership_id,content) values ($1,$2,$3,$4)',
    [alicePrivate,community,aliceMembership,JSON.stringify({name:'Alice in Oak Street',nodes:[]})]);
  await db.exec('set role service_role');
  assert.deepEqual(await beta(),before);
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261217030000_community_membership.sql','utf8'));
  await db.exec('set role service_role');
  const scope={communityId:community,membershipId:membership,permissionRevision:1};
  for(const [command,params] of [
    ['invite',{recipientHash:'a'.repeat(64),codeHash:'b'.repeat(64)}],
    ['offer',{targetId:aliceMembership,targetRevision:1}]
  ]){
    const result=await db.query('select harmonious_community_membership($1,$2,$3) as data',
      [outsider.id,command,JSON.stringify({...scope,...params})]);
    assert(!result.rows[0].data.error);
  }
  assert.deepEqual(await beta(),before);
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261217040000_community_workspace.sql','utf8'));
  await db.exec('set role service_role');

  // Seed real map, wording and Philosophy records through the 5C RPCs.
  // Alice's private work stays out of both her owner's and facilitator's views.
  const workspace=async(person,id)=>(await db.query(
    'select harmonious_community_workspace($1,$2,$3,1) as page',[person.id,community,id])).rows[0].page;
  const row=(kind,value,expectedRevision=0)=>({kind,id:value.id,value,expectedRevision});
  const save=async(person,id,changes)=>db.query('select harmonious_community_save($1,$2,$3,1,$4,$5)',
    [person.id,community,id,(await workspace(person,id)).revision,JSON.stringify(changes)]);
  async function seed(person,id,publish){
    const actor={id,name:person.name},ws={participants:[actor],maps:[],ideas:[],definitions:[]};
    const map=createOwnedMap(ws,{name:'Oak Street library',ownerId:id});
    map.visibility='private';
    const node=addNode(ws,actor,'Oak Street wording by '+person.name);
    const definition=makeDefinition(ws,{type:'principle',title:'Fairness',body:'Oak Street principle by '+person.name},id);
    await save(person,id,[row('map',map),row('idea',ws.ideas[0]),row('definition',definition)]);
    if(publish)await save(person,id,[row('map',{...map,visibility:'shared'},1)]);
    return {mapId:map.id,ideaId:node.ideaId,definitionId:definition.id};
  }
  const published=await seed(outsider,membership,true),privateWork=await seed(alice,aliceMembership,false);
  const ownerIds=(await workspace(outsider,membership)).records.map(r=>r.id);
  const memberIds=(await workspace(alice,aliceMembership)).records.map(r=>r.id);
  for(const id of Object.values(privateWork))assert(memberIds.includes(id)&&!ownerIds.includes(id));
  for(const id of Object.values(published))assert(ownerIds.includes(id));
  assert(memberIds.includes(published.mapId)&&memberIds.includes(published.ideaId)&&!memberIds.includes(published.definitionId));
  // Existing 5C work must survive adding an optional questionnaire. Keep
  // one private draft and one shared result across all the beta operations.
  const prior=await workspace(alice,aliceMembership);
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261217050000_community_questionnaire.sql','utf8'));
  await db.exec('set role service_role');
  const defaults={enabled:false,version:PILOT_VERSION,revision:0};
  assert.deepEqual(await workspace(alice,aliceMembership),{...prior,questionnaireSetting:defaults});
  const {rows:[{setting}]}=await db.query(
    'select harmonious_community_questionnaire($1,$2,$3,1,$4,true,0) as setting',
    [outsider.id,community,membership,PILOT_VERSION]);
  assert.deepEqual(setting,{...defaults,enabled:true,revision:1});
  const ws={participants:[{id:aliceMembership,name:alice.name}],maps:[],ideas:[]};
  const survey=()=>startQuestionnaire(createOwnedMap(ws,{name:'Oak Street questionnaire',ownerId:aliceMembership}));
  const draft=saveQuestionnaireDraft(survey(),{4:{rating:1,note:'Private Oak Street draft'}});
  const submitted=submitQuestionnaire(survey(),{
    4:{rating:5,note:'Shared Oak Street response'},5:{rating:4},6:{rating:3},9:{rating:1}
  });
  synchronizeIdeas(ws,submitted);
  await save(alice,aliceMembership,[row('map',draft),row('map',submitted),...ws.ideas.map(idea=>row('idea',idea))]);
  await save(alice,aliceMembership,[row('map',{...submitted,visibility:'shared'},1)]);
  const readByOwner=await workspace(outsider,membership);
  assert.deepEqual(readByOwner.questionnaireSetting,setting);
  assert(readByOwner.records.some(r=>r.id===submitted.id));
  assert(!JSON.stringify(readByOwner).includes(draft.id));
  assert(!JSON.stringify(readByOwner).includes('Private Oak Street draft'));
  assert((await workspace(alice,aliceMembership)).records.some(r=>r.id===draft.id));
  const protectedRows=await communityRows();
  assert.equal(protectedRows.records.length,8+ws.ideas.length);
  assert.equal(protectedRows.settings.length,1);
  assert.equal(protectedRows.invitations.length,1);
  assert.equal(protectedRows.transfers.length,1);
  assert.equal(protectedRows.audit.length,2);
  await request(outsider,'communities',{status:404});
  await request(outsider,'communities/detail',{status:404,body:{...scope,actorId:outsider.id}});
  const access={membershipId:membership,permissionRevision:1},base='communities/'+community;
  const disabled={status:404,headers:{'X-Harmonious-Capabilities':'community-workspace-v1'}};
  await request(outsider,base+'/workspace?'+new URLSearchParams(access),disabled);
  await request(outsider,base+'/workspace',{...disabled,method:'PUT',body:{...access,changes:[]}});
  await request(outsider,base+'/sharing',{...disabled,body:{...access,mapId:published.mapId,expectedRevision:2,visibility:'private'}});
  await request(outsider,base+'/questionnaire',{status:404,
    headers:{'X-Harmonious-Capabilities':'community-workspace-v1, community-questionnaire-v1'},
    body:{...access,version:PILOT_VERSION,enabled:false,expectedRevision:1}});
  assert.equal(protectedRows.maps.length,3);
  // Verify the test data is reachable through the community read path.
  // A comparison against maps hidden even from their owner would be weak.
  const {rows:[{page}]}=await db.query(
    'select harmonious_community_maps($1,$2,null,null,null) as page',[outsider.id,community]);
  assert.deepEqual(page.maps.map(m=>m.id).sort(),[privateMap,shared].sort());
  const aliceView=await db.query('select harmonious_community_maps($1,$2,null,null,null) as page',[alice.id,community]);
  assert.deepEqual(aliceView.rows[0].page.maps.map(m=>m.id).sort(),[alicePrivate,shared].sort());
  // Includes the owner's own beta account. Its names and profiles still
  // work normally, but no memberships, IDs, excerpts or counts appear.
  assert.deepEqual(await beta(),before);
  await request(organizer,'safety/inspect',{status:404,body:{actorId:organizer.id,mapId:shared}});
  await request(organizer,'safety/inspect',{status:404,body:{actorId:organizer.id,mapId:published.mapId}});
  await request(organizer,'safety/inspect',{status:404,body:{actorId:organizer.id,mapId:submitted.id}});
  await request(alice,'maps/delete',{status:403,body:{id:draft.id,expectedRevision:1}});
  await request(alice,'maps/delete',{status:403,body:{id:privateWork.mapId,expectedRevision:1}});
  await request(bob,'comparisons',{status:403,body:{aMapId:refs[bob.id].mapId,bMapId:shared}});
  await request(outsider,'maps/delete',{status:403,body:{id:privateMap,expectedRevision:1}});
  await request(organizer,'comparisons',{headers:delegation,status:403,body:{
    operationId:crypto.randomUUID(),aMapId:refs[alice.id].mapId,bMapId:shared
  }});
  const ownerMap=before[outsider.id].workspace.maps.find(m=>m.ownerId===outsider.id);
  const change={kind:'map',id:shared,expectedRevision:1,value:{...ownerMap,id:shared,name:'Beta only'}};
  await request(outsider,'workspace',{method:'PUT',status:409,body:{changes:[change]}});
  await asAlice([{...change,value:{...change.value,ownerId:alice.id,person:alice.name}}],409);
  await asAlice([{...change,id:alicePrivate,value:{...change.value,id:alicePrivate,ownerId:alice.id,person:alice.name}}],409);
  await asAlice([{...change,id:privateWork.mapId,value:{...change.value,id:privateWork.mapId,ownerId:alice.id,person:alice.name}}],409);
  assert.deepEqual(await beta(),before);
  assert.deepEqual(await communityRows(),protectedRows);

  // Normal beta saves still succeed. Even a beta map with the exact same ID
  // has its own content, permissions and revision history.
  const collisions=[shared,published.mapId,submitted.id].map(id=>({...change,id,value:{...change.value,id},expectedRevision:0}));
  await request(outsider,'workspace',{method:'PUT',body:{changes:collisions}});
  const personal=await request(outsider,'workspace');
  for(const {id} of collisions){
    assert.equal(personal.workspace.maps.find(m=>m.id===id).name,'Beta only');
    await request(outsider,'maps/delete',{body:{id,expectedRevision:1}});
  }
  const directed=await f.changes(alice,ws=>{
    ws.maps.find(m=>m.id===refs[alice.id].mapId).nodes[0].summary='Assisted in beta';
  });
  await asAlice(directed);
  const after=await beta();
  const map=after[alice.id].workspace.maps.find(m=>m.id===refs[alice.id].mapId);
  assert.equal(map.nodes[0].summary,'Assisted in beta');
  assert.equal(after[alice.id].inbox.unreadCount,1);
  assert(!JSON.stringify(after).includes('Oak Street'));
  assert.deepEqual(await communityRows(),protectedRows);
  console.log('Community migration preserves beta reads, Activity, moderation and active facilitation. Legacy saves and deletion cannot change community records or questionnaire settings.');
}finally{await db.close();}
