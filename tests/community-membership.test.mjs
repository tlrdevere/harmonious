import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';

const {db,store,auth,env,owner,guest,third,outsider,inputs}=await membershipFixture();
const id=()=>crypto.randomUUID();
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
const activity=()=>rows('select * from harmonious_activity_events order by id');
const capabilities='community-membership-v1,community-maps-v1';
async function request(person,path,status,{body,headers,method=body?'POST':'GET',config=env,identity=auth(person)}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':capabilities,...headers},
    body:body&&JSON.stringify(body)
  }),config,{auth:identity,store});
  const data=await response.json();
  assert.equal(response.status,status,[person?.name,method,path,data.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  assert(!JSON.stringify(data).includes('@'),'Keep addresses out of community responses');
  return data;
}
const list=person=>request(person,'communities',200);
const command=(person,action,args,status=200,options)=>request(person,'communities/'+action,status,
  {body:{actorId:person.id,...args},...options});
const scope=({id,membershipId,permissionRevision})=>({communityId:id,membershipId,permissionRevision});
const target=({membershipId,permissionRevision})=>({targetId:membershipId,targetRevision:permissionRevision});
async function current(person,communityId){
  const entry=(await list(person)).communities.find(c=>c.id===communityId);
  assert(entry,person.name+' should be a current member');
  return scope(entry);
}
const detail=(person,period,status)=>command(person,'detail',period,status);
const invite=(person,period,email,status)=>command(person,'invite',{...period,email},status);
const redeem=({code,id})=>({code,invitationId:id});
const maps=(person,period,status=200)=>request(person,'communities/'+period.communityId+'/maps',status);
const save=(person,{communityId,...access},change,status=200)=>request(person,'communities/'+communityId+'/maps',status,
  {method:'PUT',body:{...access,changes:[change]}});
async function admit(person,issuer,period){
  const invitation=await invite(issuer,period,person.email);
  const preview=await command(person,'preview',{code:invitation.code});
  assert.equal(preview.invitationId,invitation.id);
  assert.deepEqual(await command(person,'join',redeem(invitation)),{communityId:period.communityId});
  return current(person,period.communityId);
}

try{
  const initial=await store.snapshot(),beforeEvents=await activity();
  const creation={name:'Oak Street',purpose:'A shared space for Oak Street.',requestId:id()};
  const session=(person,config)=>request(person,'session',200,{config});
  assert.equal((await session(owner)).communities,true);
  for(const config of [{...env,COMMUNITY_MAPS:undefined},{...env,COMMUNITY_INVITE_KEY:'short'}]){
    assert.equal((await session(owner,config)).communities,undefined);
    await request(owner,'communities',404,{config});
    await command(owner,'create',creation,404,{config});
  }
  await request(null,'communities',401);
  await request({...owner,testAccount:true},'communities',403);
  await request(owner,'communities',409,{headers:{'X-Harmonious-Capabilities':'community-maps-v1'}});
  for(const key of ['X-Harmonious-Participant','X-Harmonious-Grant-Version'])
    await command(owner,'create',creation,403,{headers:{[key]:guest.id}});
  await command(owner,'create',creation,403,{headers:{origin:'https://elsewhere.example'}});
  await command(owner,'create',{...creation,actorId:guest.id},409);
  await request(owner,'communities?actorId='+guest.id,400);
  await request(owner,'communities/create',405);
  for(const invalid of [{name:' '},{purpose:''},{name:'a'.repeat(101)},{purpose:'a'.repeat(301)},
    {requestId:'old'},{ownerId:guest.id}])await command(owner,'create',{...creation,...invalid},400);
  await command(guest,'create',creation,403);
  await command(third,'create',creation,403); // Beta test account admin, no pilot creation rights.
  assert.deepEqual(inputs,[]);
  assert.deepEqual(await list(guest),{actorId:guest.id,canCreate:false,communities:[]});
  assert.deepEqual(await list(owner),{actorId:owner.id,canCreate:true,communities:[]});

  // Retrying one creation cannot create a second space. Two groups can use
  // the same label without sharing rights or invitations.
  const first=await command(owner,'create',creation);
  assert.deepEqual(await command(owner,'create',creation),first);
  await command(owner,'create',{...creation,purpose:'Something else'},409);
  const other=await command(owner,'create',{...creation,requestId:id(),purpose:'An unrelated group.'});
  const a=await current(owner,first.communityId),b=await current(owner,other.communityId);
  assert.notEqual(a.communityId,b.communityId);
  assert.equal((await list(owner)).communities.length,2);
  const hidden=await detail(outsider,a,404);
  assert.deepEqual(await detail(outsider,{...a,communityId:id()},404),hidden);
  await detail(owner,{...a,membershipId:b.membershipId},404);
  await command(owner,'leave',a,403);
  await command(owner,'remove',{...a,...target(a)},403);
  await invite(owner,a,'invalid',400);
  await invite(owner,a,owner.email,400);
  const issued=await invite(owner,a,'  '+guest.email.toUpperCase()+'  ');
  assert.deepEqual(Object.keys(issued).sort(),['code','expiresAt','id']);
  assert.match(issued.code,/^[A-F0-9]{32}$/);
  assert(Math.abs(Date.parse(issued.expiresAt)-Date.now()-7*86400000)<60000);
  const pending={id:issued.id,issuerName:owner.name,expiresAt:issued.expiresAt};
  assert.deepEqual((await detail(owner,a)).invitations,[pending]);
  await command(guest,'preview',{code:issued.code},404,{config:{...env,COMMUNITY_MAPS:'disabled'}});
  await command(owner,'revoke',{...b,invitationId:issued.id},404);
  await command(guest,'join',{code:issued.code},400);
  await command(guest,'join',{...redeem(issued),invitationId:id()},404);

  // Use real AccountAuth with a synthetic provider response. The intended
  // recipient still needs to verify their address and qualify for the beta.
  for(const [config,email_confirmed_at] of [[env,null],[{...env,SIGNUP_MODE:'invite',BETA_INVITE_EMAILS:owner.email},new Date().toISOString()]]){
    const identity=new AccountAuth(config,async()=>Response.json({...guest,email_confirmed_at}));
    await command(guest,'preview',{code:issued.code},403,{config,identity,headers:{cookie:identity.cookieNames()[0]+'=local'}});
  }
  const unavailable=await command(outsider,'preview',{code:issued.code},404);
  assert.deepEqual(await command(outsider,'join',redeem(issued),404),unavailable);
  assert.deepEqual(await command(outsider,'decline',redeem(issued),404),unavailable);
  assert.deepEqual(await command(guest,'preview',{code:'0'.repeat(32)},404),unavailable);
  assert(![owner.name,creation.name,creation.purpose,issued.id].some(s=>unavailable.error.includes(s)));
  await command(outsider,'preview',{code:issued.code,email:guest.email},400);
  const formatted=issued.code.toLowerCase().match(/.{4}/g).join('-');
  assert.deepEqual(await command(guest,'preview',{code:formatted}),{
    invitationId:issued.id,name:creation.name,purpose:creation.purpose,inviterName:owner.name,expiresAt:issued.expiresAt
  });
  assert.deepEqual((await list(guest)).communities,[]);
  await maps(guest,a,404);
  await command(guest,'join',{...redeem(issued),role:'facilitator'},400);
  assert.deepEqual(await command(guest,'join',redeem(issued)),first);
  assert.deepEqual(await command(guest,'join',redeem(issued),404),unavailable);
  const g=await current(guest,a.communityId);
  const minimal={id:g.communityId,name:creation.name,purpose:creation.purpose,membershipId:g.membershipId,
    permissionRevision:g.permissionRevision,role:'member'};
  assert.deepEqual((await list(guest)).communities,[minimal]);
  assert.deepEqual(await detail(guest,g),{...minimal,members:[],invitations:[],transfer:null});
  const roster=(await detail(owner,a)).members;
  assert.deepEqual(roster.find(m=>m.name===guest.name),{name:guest.name,membershipId:g.membershipId,permissionRevision:g.permissionRevision,role:'member'});
  assert.deepEqual(roster.find(m=>m.name===owner.name),{name:owner.name,membershipId:a.membershipId,permissionRevision:a.permissionRevision,role:'owner'});
  assert.equal(roster.length,2);
  await invite(guest,g,third.email,403);
  await command(guest,'archive',g,403);
  await command(owner,'remove',{...b,...target(g)},404);

  const declined=await invite(owner,a,third.email);
  await command(third,'preview',{code:declined.code});
  assert.deepEqual(await command(third,'decline',redeem(declined)),{ok:true});
  assert.deepEqual(await command(third,'join',redeem(declined),404),unavailable);
  const expired=await invite(owner,a,third.email);
  await command(third,'preview',{code:expired.code});
  await db.exec('reset role');
  try{
    await db.query(`update harmonious_community_invitations set created_at=created_at-interval '8 days',
      expires_at=expires_at-interval '8 days' where id=$1`,[expired.id]);
  }finally{await db.exec('set role service_role');}
  assert.deepEqual(await command(third,'join',redeem(expired),404),unavailable);
  assert.deepEqual(await command(third,'preview',{code:expired.code},404),unavailable);
  assert.deepEqual((await detail(owner,a)).invitations,[]);

  // A lost code can be replaced by its issuer. The old code cannot be used
  // after replacement even by someone with a previously valid preview.
  const lost=await invite(owner,b,guest.email);
  await command(guest,'preview',{code:lost.code});
  const replacement=await invite(owner,b,guest.email);
  assert.notEqual(replacement.code,lost.code);
  assert.deepEqual(await command(guest,'join',redeem(lost),404),unavailable);
  assert.equal((await command(guest,'preview',{code:replacement.code})).invitationId,replacement.id);
  await command(owner,'revoke',{...b,invitationId:replacement.id});

  // Authority changes invalidate the old tab. A facilitator can only manage
  // their own invitations. The owner can also revoke a facilitator's code.
  const changeRole=(period,role,status)=>command(owner,'role',{...a,...target(period),role},status);
  await changeRole(g,'owner',400);
  await command(owner,'role',{...a,targetId:g.membershipId,role:'facilitator'},400);
  await changeRole(g,'facilitator');
  await detail(guest,g,409);
  const promoted=await current(guest,a.communityId);
  assert(promoted.permissionRevision>g.permissionRevision);
  await save(guest,g,{action:'create',requestId:id(),name:'Old permission',nodes:[]},404);
  const byOwner=await invite(owner,a,outsider.email);
  const byGuest=await invite(guest,promoted,third.email);
  assert.deepEqual((await detail(guest,promoted)).invitations,[{id:byGuest.id,issuerName:guest.name,expiresAt:byGuest.expiresAt}]);
  assert.deepEqual((await detail(guest,promoted)).members,[]);
  assert.equal((await detail(owner,a)).invitations.length,2);
  await command(guest,'revoke',{...promoted,invitationId:byOwner.id},404);
  await invite(guest,promoted,outsider.email,409);
  assert.equal((await command(outsider,'preview',{code:byOwner.code})).invitationId,byOwner.id);
  await command(guest,'remove',{...promoted,...target(a)},403);
  await command(owner,'revoke',{...a,invitationId:byGuest.id});
  assert.deepEqual(await command(third,'preview',{code:byGuest.code},404),unavailable);
  const revoked=await invite(guest,promoted,third.email);
  await command(third,'preview',{code:revoked.code});
  await changeRole(promoted,'member');
  await invite(guest,promoted,'other@example.test',409);
  const demoted=await current(guest,a.communityId);
  await invite(guest,demoted,third.email,403);
  assert.deepEqual(await command(third,'join',redeem(revoked),404),unavailable);

  // Returning to the original role must not revive the original roster's
  // authority to promote, remove or offer ownership from a stale owner tab.
  await changeRole(g,'facilitator',409);
  for(const action of ['remove','offer'])await command(owner,action,{...a,...target(promoted)},409);

  // An old membership cannot publish again, even when the same account
  // rejoins. An already shared map disappears from current members' views.
  await changeRole(demoted,'facilitator');
  const former=await current(guest,a.communityId);
  const staleInvite=await invite(guest,former,third.email);
  const issuedBeforeRemoval=await invite(owner,a,guest.email);
  assert.deepEqual(await command(guest,'preview',{code:issuedBeforeRemoval.code},404),unavailable);
  const createMap={action:'create',requestId:id(),name:'Earlier map',nodes:[{frame:'status',title:'Earlier idea'}]};
  const {changes:[map]}=await save(guest,former,createMap);
  await save(guest,former,{action:'share',mapId:map.id,expectedRevision:map.revision});
  assert.equal((await maps(owner,a)).maps[0].id,map.id);
  await command(owner,'remove',{...a,...target(former)});
  await detail(guest,former,404);
  await maps(guest,former,404);
  assert.deepEqual((await maps(owner,a)).maps,[]);
  assert.deepEqual(await command(third,'preview',{code:staleInvite.code},404),unavailable);
  assert.deepEqual(await command(guest,'join',redeem(issuedBeforeRemoval),404),unavailable);
  const rejoined=await admit(guest,owner,a);
  assert.notEqual(rejoined.membershipId,former.membershipId);
  assert.equal((await detail(guest,rejoined)).role,'member');
  assert.deepEqual((await maps(guest,rejoined)).maps,[]);
  await save(guest,former,createMap,404);
  await save(guest,rejoined,{action:'share',mapId:map.id,expectedRevision:2},404);
  await command(owner,'remove',{...a,...target(former)},404);

  // No third person can see or accept a pending ownership offer. Replaying
  // an earlier decision must not affect a later offer.
  const t=await admit(third,owner,a);
  const offer=async()=>{
    await command(owner,'offer',{...a,...target(rejoined)});
    const outgoing=(await detail(owner,a)).transfer;
    assert.deepEqual(outgoing,{id:outgoing.id,fromName:owner.name,toName:guest.name,incoming:false});
    assert.deepEqual((await detail(guest,rejoined)).transfer,{...outgoing,incoming:true});
    assert.equal((await detail(third,t)).transfer,null);
    return {transferId:outgoing.id};
  };
  const refused=await offer();
  await command(owner,'leave',a,403);
  await command(guest,'decline-transfer',{...rejoined,...refused});
  const canceled=await offer();
  await command(guest,'accept-transfer',{...rejoined,...refused},404);
  await command(owner,'cancel-transfer',{...a,...canceled});
  await command(guest,'accept-transfer',{...rejoined,...canceled},404);
  const transfer=await offer();
  await command(third,'accept-transfer',{...t,...transfer},404);
  await command(guest,'accept-transfer',{...rejoined,...transfer});
  await detail(owner,a,409);
  await detail(guest,rejoined,409);
  assert.deepEqual(await command(outsider,'preview',{code:byOwner.code},404),unavailable);
  const successor=await current(guest,a.communityId),previous=await current(owner,a.communityId);
  assert.equal((await detail(guest,successor)).role,'owner');
  assert.equal((await detail(owner,previous)).role,'member');
  await command(owner,'archive',previous,403);
  await command(owner,'leave',previous);
  await detail(owner,previous,404);
  await command(owner,'create',creation,409);
  assert.deepEqual((await list(owner)).communities.map(c=>c.id),[b.communityId]);
  await command(guest,'leave',successor,403);
  const pendingClosure=await invite(guest,successor,outsider.email);
  await command(guest,'offer',{...successor,...target(t)});
  await command(guest,'archive',successor);
  assert.deepEqual(await command(outsider,'preview',{code:pendingClosure.code},404),unavailable);
  for(const person of [third,guest]){
    assert.deepEqual((await list(person)).communities,[]);
    await maps(person,a,404);
  }
  assert.deepEqual(await rows('select * from harmonious_community_transfers'),[]);
  assert.deepEqual(await rows('select * from harmonious_community_memberships where community_id=$1 and ended_at is null',[a.communityId]),[]);
  assert.equal((await detail(owner,b)).role,'owner');

  // Neither a raw address nor a raw code should cross the database boundary.
  const invitations=await rows('select * from harmonious_community_invitations');
  const audit=await rows('select * from harmonious_community_audit');
  assert(audit.length>0);
  assert.deepEqual([...new Set(invitations.map(i=>i.status))].sort(),['accepted','declined','expired','revoked']);
  const traces=JSON.stringify([inputs,invitations,audit]).toLowerCase();
  assert(!traces.includes('@'));
  assert(!traces.includes(env.COMMUNITY_INVITE_KEY.toLowerCase()));
  for(const i of [issued,declined,expired,lost,replacement,byGuest,byOwner,revoked,staleInvite,issuedBeforeRemoval,pendingClosure]){
    assert(!traces.includes(i.code.toLowerCase()));
    const saved=invitations.find(r=>r.id===i.id);
    assert.match(saved.recipient_hash,/^[a-f0-9]{64}$/);
    assert.match(saved.code_hash,/^[a-f0-9]{64}$/);
  }
  assert.deepEqual(await activity(),beforeEvents);
  assert.deepEqual(await store.snapshot(),initial);
  console.log('Community membership passed for admission, authority, role changes, fresh membership, transfer and archive.');
}finally{await db.close();}
