import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {newId} from '../dist/workspace.mjs';

const {db,env,store,auth,owner,guest,third,outsider,inputs}=await membershipFixture();
const caps='community-membership-v1,community-workspace-v1,community-questionnaire-v1,community-conversations-v1,community-safety-v1';
async function call(person,path,body,status=200,{method=body?'POST':'GET',headers,backend=store,config=env}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':caps,...headers}
  }),config,{auth:auth(person),store:backend});
  const result=await response.json();
  assert.equal(response.status,status,[path,result.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(result),['error']);
  return result;
}
const send=(actor,cmd,input,status,options)=>call(actor,'communities/'+cmd,{actorId:actor.id,...input},status,options);
const create=async name=>(await send(owner,'create',{name,purpose:'A fictional community',requestId:crypto.randomUUID()})).communityId;
const scope=async(person,communityId)=>{
  const {membershipId,permissionRevision}=(await call(person,'communities')).communities.find(g=>g.id===communityId);
  return {communityId,membershipId,permissionRevision};
};
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const target=g=>({targetId:g.membershipId,targetRevision:g.permissionRevision});
const invite=(g,person)=>send(owner,'invite',{...g,email:person.email});
const redeem=({code,id})=>({code,invitationId:id});
async function admit(g,person){
  await send(person,'join',redeem(await invite(g,person)));
  return scope(person,g.communityId);
}
const read=(person,g)=>call(person,'communities/'+g.communityId+'/workspace?'+new URLSearchParams(access(g)));
const visibility=(person,g,id,visibility,expectedRevision)=>call(person,'communities/'+g.communityId+'/sharing',
  {...access(g),mapId:id,visibility,expectedRevision});
async function publish(person,g,title){
  const {workspace:ws,ownedKeys,revisions}=await read(person,g);
  const own=()=>ownedAccountRecords(ws,g.membershipId,ownedKeys);
  const before=new Map(own().map(r=>[accountKey(r.kind,r.id),r.value]));
  const map=createOwnedMap(ws,{ownerId:g.membershipId,name:title});
  map.visibility='private';
  const n=createChildStatement(map.nodes,'status',newId('node')).node;
  n.title=title;map.nodes.push(n);synchronizeIdeas(ws,map);
  await call(person,'communities/'+g.communityId+'/workspace',
    {...access(g),changes:accountChanges(own(),before,revisions)},200,{method:'PUT'});
  await visibility(person,g,map.id,'shared',1);
  return map.id;
}

try{
  const oak=await scope(owner,await create('Oak Street')),river=await scope(owner,await create('River Club'));
  const b=await admit(oak,guest),other=await admit(river,guest),c=await admit(oak,third);
  const oldSpace=await scope(owner,await create('Old invitation')),blockedSpace=await scope(owner,await create('During block'));
  const previous=await invite(oldSpace,guest);
  await send(guest,'preview',{code:previous.code});
  const unrelated=await invite(oldSpace,third);
  const control='contacts/block',input={...b,targetId:oak.membershipId};
  const block=(status,options)=>send(guest,control,input,status,options);
  const hidden=await block(404); // A membership ID alone is not authorization.
  await publish(guest,b,'Oak guest');
  const mapId=await publish(owner,oak,'Oak owner');
  await publish(owner,river,'River owner');
  await publish(guest,other,'River guest');
  await visibility(owner,oak,mapId,'private',2);
  assert.deepEqual(await block(404),hidden);
  await visibility(owner,oak,mapId,'shared',3);

  for(const targetId of [owner.id,river.membershipId,crypto.randomUUID(),c.membershipId])
    assert.deepEqual(await send(guest,control,{...b,targetId},404),hidden);
  await send(outsider,control,input,404);
  await send(guest,control,{...input,permissionRevision:2},404);
  for(const invalid of [{blocked:false},{targetId:b.membershipId},{targetId:'bad'},{permissionRevision:0}])
    await send(guest,control,{...input,...invalid},400);
  await send(guest,control+'?space=other',input,400);
  await send(guest,control,{...input,actorId:owner.id},409);
  await block(409,{headers:{'X-Harmonious-Capabilities':'community-membership-v1'}});
  for(const name of ['X-Harmonious-Participant','X-Harmonious-Grant-Version'])await block(403,{headers:{[name]:guest.id}});
  await block(403,{headers:{origin:'https://other.example'}});
  await block(404,{config:{...env,COMMUNITY_MAPS:'disabled'}});
  await call(guest,'communities/'+control,null,405);
  await send({...guest,testAccount:true},control,input,403);
  const bad={communitySafety:async()=>({blocked:true,accountId:owner.id})};
  assert(!JSON.stringify(await block(503,{backend:bad})).includes(owner.id));

  assert((await read(guest,b)).workspace.maps.some(m=>m.id===mapId));
  await send(owner,'offer',{...oak,...target(b)});
  const {transfer}=await send(guest,'detail',b);
  assert(transfer.incoming);
  assert.deepEqual(await block(),{blocked:true});
  assert.deepEqual(await block(404),hidden);
  for(const [person,g,label] of [[owner,oak,'Oak guest'],[guest,b,'Oak owner'],[owner,river,'River guest'],[guest,other,'River owner']])
    assert(!JSON.stringify(await read(person,g)).includes(label));
  assert((await read(third,c)).workspace.maps.some(m=>m.id===mapId));
  const personal=async person=>call(person,'safety/list',{actorId:person.id});
  assert.deepEqual((await personal(guest)).blockedMembers,[{id:owner.id,name:owner.name}]);
  assert.deepEqual((await personal(owner)).blockedMembers,[]);
  const detail=await send(owner,'detail',oak);
  assert.equal(detail.transfer,null);
  assert.deepEqual(detail.members.find(m=>m.membershipId===b.membershipId),{...access(b),role:'member',name:guest.name});
  await send(owner,'role',{...oak,...target(b),role:'facilitator'},404);
  await send(owner,'offer',{...oak,...target(b)},404);
  await send(guest,'accept-transfer',{...b,transferId:transfer.id},404);

  // Codes are issued without looking up accounts. The verified recipient
  // cannot redeem them, even after unblocking or on another device.
  const during=await invite(blockedSpace,guest);
  assert.deepEqual(Object.keys(during).sort(),Object.keys(unrelated).sort());
  const closed=async i=>{
    const error=await send(guest,'preview',{code:i.code},404);
    for(const op of ['join','decline'])assert.deepEqual(await send(guest,op,redeem(i),404),error);
  };
  await closed(previous);await closed(during);
  // Reproduce an offer still stored when an older installation with a
  // pre-existing block adopts 5F. No invitation or transfer can revive.
  await db.query('insert into harmonious_community_transfers(community_id,from_id,to_id,id) values($1,$2,$3,$4)',
    [oak.communityId,oak.membershipId,b.membershipId,transfer.id]);
  assert.equal((await send(guest,'detail',b)).transfer,null);
  await send(guest,'accept-transfer',{...b,transferId:transfer.id},404);
  await call(guest,'safety/block',{actorId:guest.id,targetId:owner.id,blocked:false});
  await closed(previous);await closed(during);
  await send(guest,'accept-transfer',{...b,transferId:transfer.id},404);
  assert((await read(guest,b)).workspace.maps.some(m=>m.id===mapId));

  // Advance past seven days for a still-valid legacy code and trigger
  // housekeeping through a different pair. Use only fictional timestamps.
  await db.exec('reset role');
  try{
    await db.query("update harmonious_community_invitations set created_at=now()-interval '10 days' where id in ($1,$2)",
      [previous.id,during.id]);
    await db.query("update harmonious_community_cutoffs set ended_at=now()-interval '8 days'");
  }finally{await db.exec('set role service_role');}
  await store.block(third.id,outsider.id,true);
  await store.block(third.id,outsider.id,false);
  await closed(during);await closed(previous);
  await send(third,'join',redeem(unrelated));
  await admit(oldSpace,guest);

  // Revocation and return invalidate old contact forms. The caller cannot
  // use a removed target's previous admission or their own earlier role.
  await send(owner,'role',{...oak,...target(b),role:'facilitator'});
  await block(404);
  const promoted=await scope(guest,oak.communityId);
  const pending=await send(guest,'invite',{...promoted,email:outsider.email});
  await send(owner,'remove',{...oak,...target(promoted)});
  await send(outsider,'join',redeem(pending),404);
  await send(owner,control,{...oak,targetId:b.membershipId},404);
  await admit(oak,guest);
  await send(guest,control,{...promoted,targetId:oak.membershipId},404);
  assert(!JSON.stringify(inputs).includes('@'));
  console.log('Community blocks passed for scoped targets, account-wide effects, admission changes, blocked offers and suppressed invitations.');
}finally{await db.close();}
