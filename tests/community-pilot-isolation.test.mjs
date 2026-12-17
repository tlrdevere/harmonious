// Follow the same two authors through both groups, their personal accounts,
// a block and removal. Compare text AND identifiers in complete responses.
import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {membershipFixture} from './community-membership-fixture.mjs';
import {caps} from './facilitation-fixture.mjs';
import {edit,addNode} from './accounts.test.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {conversationCounts,conversationOverview,searchInteractions} from '../dist/interaction-presentation.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {newId} from '../dist/workspace.mjs';
import {WorkspaceController} from '../dist/workspace-ui.mjs';

const {owner,guest,third:admin,outsider,db,store,auth,env}=await membershipFixture();
env.MODERATION_ADMIN_ID=admin.id;
const capabilities=caps+',community-membership-v1,community-workspace-v1,community-questionnaire-v1,community-conversations-v1,community-safety-v1';
const personal='My grandfather taught me to mend clocks',published='The town clock is a landmark';
function absent(data,...values){
  const text=JSON.stringify(data);
  for(const value of values.flat())assert(value&&!text.includes(value),'Unexpected marker '+value);
}
async function api(person,path,body,status=200,method=body?'POST':'GET'){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':capabilities}
  }),env,{auth:auth(person),store});
  const data=await response.json();
  assert.equal(response.status,status,path+' '+(data.error||''));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const command=(person,part,params,status)=>api(person,'communities/'+part,{actorId:person.id,...params},status);
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const scope=g=>({communityId:g.id,...access(g)});
const read=(person,g,path='workspace',status)=>api(person,'communities/'+g.id+'/'+path+'?'+new URLSearchParams(access(g)),undefined,status);
const post=(person,g,path,body,status)=>api(person,'communities/'+g.id+'/'+path,{...access(g),...body},status,path==='workspace'?'PUT':'POST');
async function invite(g,person){
  const {code}=await command(owner,'invite',{...scope(g),email:person.email});
  const {invitationId}=await command(person,'preview',{code});
  await command(person,'join',{code,invitationId});
  return (await api(person,'communities')).communities.find(item=>item.id===g.id);
}
async function save(person,g,mutate){
  const {workspace,actor,ownedKeys,revisions}=await read(person,g);
  const owned=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const baseline=new Map(owned().map(r=>[accountKey(r.kind,r.id),r.value]));
  const {result,discussionAudience}=mutate(workspace,revisions);
  await post(person,g,'workspace',{changes:accountChanges(owned(),baseline,revisions),discussionAudience});
  return result;
}
async function map(person,g,title,shared=true){
  const result=await save(person,g,workspace=>{
    const m=createOwnedMap(workspace,{ownerId:g.membershipId,name:title});
    m.visibility='private';
    const n=createChildStatement(m.nodes,'status',newId('node')).node;
    n.title=title;m.nodes.push(n);synchronizeIdeas(workspace,m);
    return {result:{target:{type:'node',mapId:m.id,nodeId:n.id},markers:[title,m.id,n.id,n.ideaId]}};
  });
  if(shared)await post(person,g,'sharing',{mapId:result.target.mapId,visibility:'shared',expectedRevision:1});
  return result;
}
async function seed(name,proposal,idea,note,question){
  const {communityId}=await command(owner,'create',{name,purpose:'Compare our ideas',requestId:crypto.randomUUID()});
  const a=(await api(owner,'communities')).communities.find(g=>g.id===communityId);
  const b=await invite(a,guest),c=await invite(a,admin);
  const source=await map(owner,a,proposal),answer=await map(guest,b,idea),privateMap=await map(guest,b,note,false);
  const {comparisonThread:t}=await post(owner,a,'comparisons',{aMapId:source.target.mapId,bMapId:answer.target.mapId});
  const message=await save(owner,a,(ws,revisions)=>{
    const entry=makeDiscussion(ws,{comparisonId:t.id,kind:'interaction',action:'request_explanation',
      target:answer.target,body:question,interaction:{mode:'inquiry',options:[]}},a.membershipId);
    ws.discussions.push(entry);
    return {result:entry,discussionAudience:{[t.id]:{visibility:'shared',revision:revisions[accountKey('map',source.target.mapId)]}}};
  });
  const inbox=await read(guest,b,'activity');
  assert.equal(inbox.unreadCount,1);
  assert.deepEqual(inbox.items.map(item=>item.body),[question]);
  const notice=inbox.items[0].id;
  const pair=[t.id,message.id,question,notice];
  return {a,b,c,source,answer,privateMap,t,message,notice,pair,
    all:[name,communityId,a.membershipId,b.membershipId,c.membershipId,...source.markers,...answer.markers,...privateMap.markers,...pair]};
}

// Capture the exact file bytes from the production download handler. No
// browser storage, real accounts or files are involved in this check.
async function download(workspace,community){
  let file;
  const previous=globalThis.document;
  try{
    globalThis.document={createElement:tag=>{
      assert.equal(tag,'a');
      return {click(){assert.equal(this.download,'Harmonious-workspace.json');file=resolveObjectURL(this.href);}};
    }};
    WorkspaceController.prototype.download.call({workspace,account:{community},collectWork:()=>true,message(){}});
  }finally{
    if(previous===undefined)delete globalThis.document;else globalThis.document=previous;
  }
  if(community){assert.equal(file,undefined);return;}
  assert.equal(file.type,'application/json');
  return JSON.parse(await file.text());
}
function search(ws,group,expected){
  const query=group.message.body;
  assert.equal(conversationCounts(ws,group.t.id).size,expected);
  assert.equal(conversationOverview(ws,group.t.id,{query}).length,expected);
  assert.equal(searchInteractions(ws,[group.message],{query}).total,expected);
}
async function checkPersonal(oak,river){
  for(const person of [owner,guest,admin,outsider]){
    const view=await api(person,'workspace'),inbox=await api(person,'activity');
    const file=await download(view.workspace);
    assert.deepEqual(file,view.workspace);
    absent([view,inbox,file],oak.all,river.all);
    assert.equal(inbox.unreadCount,0);
    assert.equal(JSON.stringify(file).includes(personal),person===guest);
    for(const group of [oak,river])search(file,group,0);
  }
}
try{
  await edit(store,owner,ws=>{addNode(ws,owner,published);ws.maps.find(m=>m.ownerId===owner.id).visibility='shared';});
  await edit(store,guest,ws=>addNode(ws,guest,personal));
  const oak=await seed('Oak Street','Longer library hours','Reading rooms for neighbors','My old library card','When is the reading room busiest?');
  const river=await seed('River Club','Restore the footbridge','An accessible river path','My canoe journal','How steep is the footbridge?');
  assert(JSON.stringify(await api(outsider,'workspace')).includes(published));
  await checkPersonal(oak,river);
  absent(await api(outsider,'communities'),oak.all,river.all);
  for(const [here,other] of [[oak,river],[river,oak]]){
    const {a,b,c,source,answer,privateMap,pair,notice}=here;
    const view=await read(guest,b),inbox=await read(guest,b,'activity');
    const opened=await post(guest,b,'activity/open',{id:notice});
    absent([view,inbox,opened],other.all,personal,published);
    assert.equal(view.workspace.maps.length,3);
    for(const marker of privateMap.markers)assert(JSON.stringify(view).includes(marker));
    search(view.workspace,here,1);search(view.workspace,other,0);
    await download(view.workspace,b);
    absent(await read(owner,a),privateMap.markers,other.all);
    const observer=await read(admin,c),empty=await read(admin,c,'activity');
    assert.equal(observer.workspace.maps.length,2);
    assert.equal(empty.unreadCount,0);assert.equal(empty.items.length,0);
    search(observer.workspace,here,0);
    const inspect=await command(admin,'moderation/inspect',{communityId:a.id,mapId:answer.target.mapId});
    assert.equal(inspect.name,answer.markers[0]);
    absent([observer,empty,inspect],pair,privateMap.markers,other.all);
    const denied=[await read(null,b,'workspace',401),await read(outsider,b,'workspace',404),
      await read(guest,{...b,id:other.a.id},'workspace',404),await post(guest,other.b,'activity/open',{id:notice},404),
      await post(outsider,b,'activity/open',{id:notice},404),await post(admin,c,'activity/open',{id:notice},404),
      await command(admin,'moderation/inspect',{communityId:a.id,mapId:privateMap.target.mapId},404)];
    absent(denied,here.all,other.all);
    assert(JSON.stringify(view).includes(source.markers[0]));
  }
  await command(guest,'contacts/block',{...scope(oak.b),targetId:oak.a.membershipId});
  for(const g of [oak,river]){
    for(const [actor,member,other] of [[guest,g.b,g.source],[owner,g.a,g.answer]]){
      const data=await read(actor,member),inbox=await read(actor,member,'activity');
      absent([data,inbox],other.markers,g.pair);search(data.workspace,g,0);
      assert.equal(inbox.unreadCount,0);assert.equal(inbox.items.length,0);
    }
    await post(guest,g.b,'activity/open',{id:g.notice},404);
  }
  await checkPersonal(oak,river);
  await command(owner,'remove',{...scope(oak.a),targetId:oak.b.membershipId,targetRevision:oak.b.permissionRevision});
  await store.block(guest.id,owner.id,false);
  const revoked=[await read(guest,oak.b,'workspace',404),await read(guest,oak.b,'activity',404),
    await post(guest,oak.b,'activity/open',{id:oak.notice},404)];
  absent(revoked,oak.all,river.all);
  const past=await command(guest,'retained/open',{membershipId:oak.b.membershipId});
  assert(JSON.stringify(past).includes(oak.privateMap.markers[0]));
  absent(past,oak.source.markers,oak.pair,river.all);
  const active=await read(guest,river.b);
  absent(active,oak.all);search(active.workspace,river,1);
  await checkPersonal(oak,river);
  console.log('The same personal accounts and two communities kept names, IDs, downloads, Activity, counts, inspection and search isolated across block, removal and unblock.');
}finally{await db.close();}
