/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
For previously released MIT material, see LICENSES/MIT.txt.
*/
import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {testSpaces} from '../worker/test-spaces.mjs';
import {provisionSQL} from '../scripts/fictional-spaces/provision.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {accountChanges,accountKey,ownedAccountRecords,INQUIRY_CAPABILITY} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {PILOT_VERSION,QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const {db,store,auth,owner,guest,env:ordinary}=await membershipFixture();
const {COMMUNITY_MAPS,COMMUNITY_INVITE_KEY,COMMUNITY_CREATOR_IDS,...base}=ordinary;
const env={...base,TEST_ACCOUNT_ADMIN_ID:owner.id,MODERATION_ADMIN_ID:owner.id};
const caps=['community-membership-v1','community-workspace-v1','community-questionnaire-v1',
  'community-conversations-v1',INQUIRY_CAPABILITY,QUESTIONNAIRE_CATALOG_CAPABILITY].join(',');
async function request(path,{person=owner,config=env,body,method=body?'POST':'GET',headers,status=200}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':caps,...headers}
  }),config,{auth:auth(person),store});
  const data=await response.json();
  assert.equal(response.status,status,[method,path,data.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const path=(space,part='workspace')=>'communities/'+space.id+'/'+part;
const scope=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const read=(space,options)=>request(path(space)+'?'+new URLSearchParams(scope(space)),options);
const save=(space,body,status)=>request(path(space),{body:{...scope(space),...body},method:'PUT',status});
function edit({workspace,actor,ownedKeys,revisions},action){
  const own=ws=>ownedAccountRecords(ws,actor.id,ownedKeys);
  const baseline=new Map(own(workspace).map(r=>[accountKey(r.kind,r.id),r.value]));
  const next=structuredClone(workspace);
  action(next,actor.id);
  for(const m of next.maps)if(m.ownerId===actor.id)synchronizeIdeas(next,m);
  return accountChanges(own(next),baseline,revisions);
}
const install=async who=>{
  await db.exec('reset role');
  try{await db.exec(provisionSQL(who));}finally{await db.exec('set role service_role');}
};
try{
  const personal=await store.snapshot();
  assert.throws(()=>provisionSQL("'; select 1; --"));
  await install(owner.id);
  await assert.rejects(install(guest.id),/Conflicting/);
  assert.deepEqual(await store.snapshot(),personal);
  const session=await request('session');
  assert.equal(session.communities,true);
  assert.equal(session.testSpaces,true);
  for(const person of [null,guest,{...owner,testAccount:true},{...owner,email:''}]){
    const s=await request('session',{person});
    assert.equal(s.testSpaces,undefined);
    assert.equal(s.communities,undefined);
    await request('communities',{person,status:person?404:401});
  }
  for(const config of [base,{...env,COMMUNITY_MAPS:'disabled'},{...env,MODERATION_ADMIN_ID:guest.id}]){
    assert.equal((await request('session',{config})).testSpaces,undefined);
    await request('communities',{config,status:404});
  }
  for(const action of ['create','join','invite','detail','remove','leave','archive','offer','contacts/block',
    'moderation/list','retained/list'])await request('communities/'+action,{body:{},status:404});
  const list=await request('communities'),[forum,street]=list.communities;
  assert.deepEqual(list.communities.map(({id,name})=>({id,name})),testSpaces);
  assert.equal(list.canCreate,false);
  assert.notEqual(forum.membershipId,street.membershipId);
  assert.deepEqual((await request('communities',{config:ordinary})).communities,[]);
  const ids=new Set();
  for(const space of [forum,street]){
    const view=await read(space);
    assert.equal(view.actor.id,space.membershipId);
    assert.equal(view.actor.name,owner.name);
    assert.equal(view.workspace.maps.length,24);
    assert.equal(view.workspace.participants.length,25);
    assert(view.questionnaireSetting.enabled&&view.questionnaireSetting.version===PILOT_VERSION);
    assert(!JSON.stringify(view).includes(owner.id));
    assert(view.workspace.participants.some(p=>p.name===(space===forum?'Elena Park':'Maya Chen')));
    for(const map of view.workspace.maps){
      assert(map.visibility==='shared'&&map.ownerId!==space.membershipId&&!ids.has(map.ownerId));
      ids.add(map.ownerId);
    }
    await read(space,{person:guest,status:404});
    await read(space,{config:ordinary,status:404});
    await read({...space,membershipId:view.workspace.maps[0].ownerId},{status:404});
    await read({...space,id:crypto.randomUUID()},{status:404});
    await read(space,{headers:{'X-Harmonious-Participant':guest.id},status:403});
    await request(path(space,'questionnaire'),{body:{...scope(space)},status:404});
    await request(path(space,'maps'),{status:404});
    const first=view.workspace.maps[0];
    await save(space,{changes:[{kind:'map',id:first.id,value:{...first,name:'Unauthorized'},expectedRevision:1}]},403);
  }
  await read({...forum,membershipId:street.membershipId},{status:404});
  const initial=await read(forum);
  const changes=edit(initial,(ws,ownerId)=>{
    const map=createOwnedMap(ws,{name:'My answers in Civic Forum',ownerId});
    map.visibility='private';
    submitQuestionnaire(startQuestionnaire(map,PILOT_VERSION),{3:{rating:4},7:{rating:2},11:{rating:4},16:{rating:5}});
  });
  await save(forum,{changes,questionnaireRevision:initial.questionnaireSetting.revision});
  const mine=changes.find(c=>c.kind==='map').value;
  const theirs=initial.workspace.maps[0];
  const compare=(other,status)=>request(path(forum,'comparisons'),{status,body:{
    ...scope(forum),aMapId:mine.id,bMapId:other.id}});
  await compare((await read(street)).workspace.maps[0],404);
  const {comparisonThread:thread}=await compare(theirs);
  const current=await read(forum);
  const text='What would make you reconsider this view?';
  const question=edit(current,(ws,id)=>{
    const target={type:'node',mapId:theirs.id,nodeId:theirs.nodes.find(n=>n.questionnaireItem).id};
    ws.discussions.push(makeDiscussion(ws,{kind:'interaction',comparisonId:thread.id,
      action:'request_explanation',target,body:text,interaction:{mode:'inquiry',options:[]}},id));
  });
  await save(forum,{changes:question,discussionAudience:{[thread.id]:{
    revision:current.revisions[accountKey('map',mine.id)],visibility:'private'}}});
  await install(owner.id);
  const reopened=await read(forum,{person:{...owner}});
  assert(reopened.workspace.discussions.some(d=>d.body===text));
  assert(reopened.workspace.maps.some(m=>m.id===mine.id&&m.visibility==='private'));
  const other=JSON.stringify(await read(street));
  for(const value of [mine.id,theirs.id,thread.id,text])assert(!other.includes(value));
  assert.deepEqual(await store.snapshot(),personal);
  // Enforce the fixture boundary in Postgres, even outside the Worker.
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,4);
  const insert='insert into harmonious_community_memberships(community_id,account_id,role,fictional_name) values ($1,$2,$3,$4)';
  const outside=crypto.randomUUID();
  await db.query("insert into harmonious_communities(id,name) values($1,'Ordinary')",[outside]);
  for(const values of [[outside,null,'member','Fiction'],[outside,guest.id,'member','Fiction'],
    [forum.id,guest.id,'member',null],[forum.id,null,'member',null],[forum.id,null,'facilitator','Fiction']])
    await assert.rejects(db.query(insert,values),e=>e.code==='23514');
  await db.query('delete from harmonious_community_records where id=$1',[theirs.id]);
  await assert.rejects(install(owner.id),/Conflicting/);
}finally{await db.close();}
console.log('Signed-in spaces preserve the personal workspace, private questions, isolated rosters and account-only access.');
