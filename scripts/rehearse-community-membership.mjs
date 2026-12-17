// Optional local PostgreSQL rehearsal. No endpoint arguments, mail or real identities.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';

const digest=()=>randomBytes(32).toString('hex');
const rpc=(actor,command,input={})=>
  `public.harmonious_community_membership('${actor}','${command}','${JSON.stringify(input)}'::jsonb)`;
const query=(...args)=>`set role service_role; select ${rpc(...args)};`;
const result=await withRecoverySandbox(async ({source:db})=>{
  const {schema,version,race}=await prepareCommunitySandbox(db);
  assert(schema.some(m=>m.name==='community_membership'));
  const users=Array.from({length:6},()=>randomUUID());
  const [owner,guest,other,writer,reader,visitor]=users;
  await db.sql(`insert into auth.users(id) values ${users.map(id=>`('${id}')`).join(',')};
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
    select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Reader '||left(id::text,6)) from auth.users;`);
  const run=async (...args)=>JSON.parse(await db.sql(query(...args)));
  const {communityId}=await run(owner,'create',{
    requestId:randomUUID(),name:'Oak Street',purpose:'Fictional group for two sessions'
  });
  assert(communityId);
  async function scope(actor,role){
    const {communities}=await run(actor,'list');
    assert.equal(communities.length,1);
    const [member]=communities;
    assert.equal(member.id,communityId);
    assert.equal(member.role,role);
    return {communityId,membershipId:member.membershipId,permissionRevision:member.permissionRevision};
  }
  const original=await scope(owner,'owner');
  async function target(member){
    const {members}=await run(owner,'detail',original);
    const match=members.find(m=>m.membershipId===member.membershipId);
    assert.equal(match.permissionRevision,member.permissionRevision);
    return {...original,targetId:match.membershipId,targetRevision:match.permissionRevision};
  }
  const holdGroup=`do $$begin perform 1 from public.harmonious_communities where id='${communityId}' for update;end $$`;
  const compete=async (label,...attempts)=>(await race(label,holdGroup,attempts)).map(JSON.parse);
  const holdChange=(command,input)=>`set local role service_role; do $$begin
    if ${rpc(owner,command,input)}->>'ok' is distinct from 'true' then raise exception 'Change failed'; end if;
  end $$`;
  async function invite(actor,issuer=owner,access=original){
    const hashes={recipientHash:digest(),codeHash:digest()};
    const {id}=await run(issuer,'invite',{...access,...hashes});
    assert(id);
    const {invitationId}=await run(actor,'preview',hashes);
    assert.equal(invitationId,id);
    return {invitationId,...hashes};
  }
  const disposition=id=>db.sql(`select status from public.harmonious_community_invitations where id='${id}';`);
  const admissions=actor=>db.sql(`select count(*) from public.harmonious_community_memberships
    where community_id='${communityId}' and account_id='${actor}';`);

  // Two tabs of the same account try to join with the same invitation.
  const code=await invite(guest);
  const join=query(guest,'join',code);
  const attempts=await compete('duplicate_admission',join,join);
  assert.equal(attempts.filter(x=>x.communityId===communityId).length,1);
  assert.equal(attempts.filter(x=>x.error==='unavailable').length,1);
  assert.equal(await disposition(code.invitationId),'accepted');
  assert.equal(await admissions(guest),'1');
  const successor=await scope(guest,'member');

  // Either transaction may win. The admission, disposition and response must agree.
  const second=await invite(other);
  const [redeem,revoke]=await compete('admission_or_revocation',query(other,'join',second),
    query(owner,'revoke',{...original,invitationId:second.invitationId}));
  const admitted=redeem.communityId===communityId;
  if(admitted)assert(revoke.error);
  else{
    assert.equal(redeem.error,'unavailable');
    assert.equal(revoke.ok,true);
  }
  const outcome=await disposition(second.invitationId);
  assert.equal(outcome,admitted?'accepted':'revoked');
  assert.equal(await admissions(other),admitted?'1':'0');
  assert.equal((await run(other,'join',second)).error,'unavailable');

  // Also force revocation to commit first, after the recipient has reviewed the code.
  const cancelled=await invite(reader);
  const [late]=await race('revocation_first',holdChange('revoke',{...original,invitationId:cancelled.invitationId}),
    [query(reader,'join',cancelled)]);
  assert.equal(JSON.parse(late).error,'unavailable');
  assert.equal(await disposition(cancelled.invitationId),'revoked');
  assert.equal(await admissions(reader),'0');

  // While demotion is uncommitted, try an outstanding invitation and a new issue.
  assert.equal((await run(writer,'join',await invite(writer))).communityId,communityId);
  const previous=await target(await scope(writer,'member'));
  const promotion={...previous,role:'facilitator'};
  assert.equal((await run(owner,'role',promotion)).ok,true);
  const facilitator=await scope(writer,'facilitator');
  const pending=await invite(reader,writer,facilitator);
  const demotion={...await target(facilitator),role:'member'};
  const [use,issue]=(await race('facilitator_demotion',holdChange('role',demotion),[
    query(reader,'join',pending),
    query(writer,'invite',{...facilitator,recipientHash:digest(),codeHash:digest()})
  ])).map(JSON.parse);
  assert.equal(use.error,'unavailable');
  assert(issue.error);
  assert.equal(await admissions(reader),'0');
  assert.equal(await disposition(pending.invitationId),'revoked');
  assert.equal(await db.sql("select count(*) from public.harmonious_community_invitations where status='pending';"),'0');
  // Replaying the owner's old promotion must not undo the later demotion.
  for(const [command,input] of [['role',promotion],['offer',previous],['remove',previous]])
    assert.equal((await run(owner,command,input)).error,'stale');

  // Keep removal uncommitted while two old tabs attempt to publish and edit.
  const author=await scope(writer,'member');
  const commit=change=>`set role service_role;
    select public.test_commit('${writer}','${communityId}','${author.membershipId}',
      ${author.permissionRevision},'${JSON.stringify([change])}'::jsonb);`;
  const draft={action:'create',requestId:randomUUID(),name:'A private draft',nodes:[]};
  const [{id:mapId}]=JSON.parse(await db.sql(commit(draft))).changes;
  const blocked=await race('removal_during_save',holdChange('remove',await target(author)),[
    commit({action:'share',mapId,expectedRevision:1}),
    commit({action:'edit',mapId,expectedRevision:1,name:'Uncommitted edit',nodes:[]})
  ]);
  assert.deepEqual(blocked,['PT404','PT404']);
  assert.equal(await db.sql(commit(draft)),'PT404');
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_maps
    where id='${mapId}' and revision=1 and visibility='private' and content->>'name'='A private draft';`),'1');
  assert.deepEqual((await run(writer,'list')).communities,[]);

  // The outgoing owner may only leave with a fresh, post-transfer membership scope.
  assert.equal((await run(owner,'offer',await target(successor))).ok,true);
  const {transfer}=await run(guest,'detail',successor);
  assert.equal(transfer.incoming,true);
  const [leave,accept]=await compete('last_owner_or_successor',query(owner,'leave',original),
    query(guest,'accept-transfer',{...successor,transferId:transfer.id}));
  assert(leave.error);
  assert.equal(accept.ok,true);
  const outgoing=await scope(owner,'member');
  const incoming=await scope(guest,'owner');
  assert(outgoing.permissionRevision>original.permissionRevision);
  assert(incoming.permissionRevision>successor.permissionRevision);
  assert.equal((await run(owner,'leave',outgoing)).ok,true);
  assert.equal(await db.sql(`select account_id from public.harmonious_community_memberships
    where community_id='${communityId}' and role='owner' and ended_at is null;`),guest);

  // Hold the first 29 failures in one transaction while two other sessions
  // compete for the last attempt allowed this quarter-hour.
  const invalid={recipientHash:digest(),codeHash:digest()};
  const throttle=await race('concurrent_attempt_limit',
    `set local role service_role; do $$begin
       for i in 1..29 loop perform ${rpc(visitor,'preview',invalid)}; end loop;
     end $$`,Array(2).fill(query(visitor,'preview',invalid)));
  assert.deepEqual(throttle.map(s=>JSON.parse(s).error).sort(),['limit','unavailable']);
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_audit
    where actor_id='${visitor}' and action='attempt';`),'30');
  assert.equal(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'),'0');
  return {version,duplicateAdmissions:0,admissionOrRevocation:outcome,blockedAfterRevocation:true,
    blockedAfterDemotion:2,staleOwnerActions:3,blockedSaves:blocked.length,blockedReplay:true,
    activeOwners:1,attemptLimit:30,deadlocks:0};
});
console.log(JSON.stringify(result));
