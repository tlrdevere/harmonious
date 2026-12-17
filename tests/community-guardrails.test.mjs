import assert from 'node:assert/strict';
import {membershipFixture} from './community-membership-fixture.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {SupabaseStore} from '../worker/supabase-store.mjs';

const {db,env,store,auth,owner,guest,third,outsider,inputs}=await membershipFixture();
async function send(person,action,input,status=200,backend=store,config=env){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+(action?'/'+action:''),{
    headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':'community-membership-v1'},
    method:action?'POST':'GET',body:action?JSON.stringify({actorId:person.id,...input}):undefined
  }),config,{store:backend,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,status,action+' '+(data.error||''));
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const create=(status)=>send(owner,'create',{name:'Garden circle',purpose:'Growing together',requestId:crypto.randomUUID()},status);
const snapshot=async person=>{
  const {id,membershipId,permissionRevision}=(await send(person)).communities[0];
  return {communityId:id,membershipId,permissionRevision};
};
try{
  await create();
  const scope=await snapshot(owner);
  const invite=(email,status)=>send(owner,'invite',{...scope,email},status);
  const first=await invite(guest.email);
  const code={code:first.code};
  const join={...code,invitationId:first.id};
  // Only the live verified address is eligible. Even the same account
  // cannot redeem it under a different address, or after key rotation.
  const hidden=await send({...guest,email:third.email},'preview',code,404);
  assert.deepEqual(await send(guest,'preview',code,404,store,{...env,COMMUNITY_INVITE_KEY:crypto.randomUUID()}),hidden);
  await send(guest,'preview',code);
  for(const [a,b] of [[owner,guest],[guest,owner]]){
    await store.block(a.id,b.id,true);
    assert.deepEqual(await send(guest,'preview',code,404),hidden);
    assert.deepEqual(await send(guest,'join',join,404),hidden);
    await store.block(a.id,b.id,false);
  }
  await send(guest,'join',join,404);
  const fresh=await invite(guest.email);
  await send(guest,'join',{code:fresh.code,invitationId:fresh.id});
  const member=await snapshot(guest);
  const target={...scope,targetId:member.membershipId,targetRevision:member.permissionRevision};
  await store.block(owner.id,guest.id,true);
  await send(owner,'offer',target,404);
  await store.block(owner.id,guest.id,false);
  await send(owner,'offer',target);
  const {transfer}=await send(guest,'detail',member);
  await store.block(guest.id,owner.id,true);
  assert.equal((await send(guest,'detail',member)).transfer,null);
  await send(guest,'accept-transfer',{...member,transferId:transfer.id},404);
  // A block has already cancelled the transfer. Owners can still remove
  // someone from the minimal roster while the block remains in effect.
  await send(owner,'cancel-transfer',{...scope,transferId:transfer.id},404);
  await send(owner,'remove',target);

  // Don't echo unrecognized data, provider messages, or a roster accidentally
  // returned to an ordinary member by a future procedure.
  const malformed=value=>({communityMembership:async()=>value});
  const normal=(await send(owner)).communities[0];
  const leaked='unexpected-private-field';
  for(const bad of [{communities:[{...normal,email:leaked}]},{communities:null},
    {error:leaked},{communities:[],debug:leaked}]){
    assert(!JSON.stringify(await send(owner,'',{},503,malformed(bad))).includes(leaked));
  }
  await send(owner,'detail',scope,503,malformed({...normal,role:'member',transfer:null,
    members:[{membershipId:scope.membershipId,name:leaked,role:'owner',permissionRevision:1}],invitations:[]}));
  await send(owner,'invite',{...scope,email:third.email},503,malformed({...first,email:leaked}));
  const denied=new SupabaseStore(env,async()=>Response.json({message:leaked},{status:403}));
  assert(!JSON.stringify(await send(owner,'',{},503,denied)).includes(leaked));
  const count=inputs.length;
  await send(owner,'list',{},404);
  await send(owner,'constructor',{},404);
  await send(owner,'preview',{code:'XYZ'},400);
  await send(owner,'invite',{...scope,email:'x'.repeat(4100)},413);
  assert.equal(inputs.length,count);

  for(let i=2;i<30;i++)await invite(third.email);
  await invite(outsider.email,429);
  for(let i=0;i<30;i++)await send(outsider,'preview',code,404);
  await send(outsider,'preview',code,429);
  await send(outsider,'join',join,429);
  // Only an attempt and its time are recorded for a failed code check.
  const attempts=await db.query('select community_id,action from harmonious_community_audit where actor_id=$1',[outsider.id]);
  assert.equal(attempts.rows.length,30);
  assert(attempts.rows.every(a=>a.community_id===null&&a.action==='attempt'));
  for(let i=1;i<10;i++)await create();
  await create(429);
  assert.equal((await send(owner)).communities.length,10);
  await db.exec("reset role; update harmonious_community_audit set created_at=created_at-interval '2 hours'; set role service_role");
  await create();
  await invite(outsider.email);
  await send(outsider,'preview',code,404);
  console.log('Membership checks passed for blocked contact, rate limits, verified email, key changes and response privacy.');
}finally{await db.close();}
