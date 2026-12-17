// Run node scripts/rehearse-community-contacts.mjs from the repository root
// with the same local Docker setup as rehearse-community-conversations.mjs.
// All identities, codes and map data are fictional. No networked database.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';
import {rehearseRetained} from './rehearse-community-retained.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';

const digest=()=>randomBytes(32).toString('hex');
const result=await withRecoverySandbox(async({source:db})=>{
  const {schema,version,race}=await prepareCommunitySandbox(db);
  assert(schema.some(s=>s.name==='community_safety'));
  const [owner,guest]=[randomUUID(),randomUUID()];
  const members=(actor,cmd,args)=>`public.harmonious_community_membership('${actor}','${cmd}','${JSON.stringify(args)}')`;
  const query=(...args)=>`set role service_role;select ${members(...args)};`;
  const run=async(...args)=>JSON.parse(await db.sql(query(...args)));
  const hold=expr=>`set local role service_role;do $$begin perform ${expr}; end $$`;
  await db.sql(`insert into auth.users(id) values ('${owner}'),('${guest}');
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
    select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Member') from auth.users;
    create function public.test_contact(uuid,jsonb) returns text language plpgsql security invoker as $$
      begin return public.harmonious_community_contacts($1,'block',$2)::text;
       exception when sqlstate 'PT404' then return 'PT404';end $$;`);
  const scope=async(actor,communityId)=>{
    const {membershipId,permissionRevision}=(await run(actor,'list',{})).communities.find(g=>g.id===communityId);
    return {communityId,membershipId,permissionRevision};
  };
  const create=async name=>scope(owner,(await run(owner,'create',{name,purpose:'fictional',requestId:randomUUID()})).communityId);
  const recipientHash=digest();
  const hashes=()=>({codeHash:digest(),recipientHash});
  const code=async g=>{const h=hashes();const {id}=await run(owner,'invite',{...g,...h});return {...h,invitationId:id};};
  const first=await create('Oak'),before=await create('River'),during=await create('Hill'),after=await create('Park');
  const old=await code(before);
  assert.equal((await run(guest,'join',await code(first))).communityId,first.communityId);
  const other=await scope(guest,first.communityId);
  const offer={...first,targetId:other.membershipId,targetRevision:1};
  await run(owner,'offer',offer);
  const {transfer}=await run(guest,'detail',other);
  const ws={participants:[{id:first.membershipId,name:'Member'}],maps:[],ideas:[],endorsements:[]};
  const map=createOwnedMap(ws,{ownerId:first.membershipId,name:'Fictional map'});
  map.visibility='shared';
  await db.sql(`insert into public.harmonious_community_records(community_id,membership_id,kind,id,revision,content)
    values('${first.communityId}','${first.membershipId}','map','${map.id}',1,
      '${JSON.stringify(map).replaceAll("'","''")}'::jsonb);`);

  // One member blocks the other from a map. Admission, promotion and
  // acceptance in other sessions must recheck contact after the lock clears.
  const block=`public.test_contact('${guest}','${JSON.stringify({...other,targetId:first.membershipId})}')`;
  const fresh=hashes(),newer=hashes();
  const [accept,promote,join,issued]=(await race('wait_for_contact',hold(block),[
    query(guest,'accept-transfer',{...other,transferId:transfer.id}),query(owner,'role',{...offer,role:'facilitator'}),
    query(guest,'join',old),query(owner,'invite',{...during,...fresh})])).map(JSON.parse);
  assert.equal(accept.error,'unavailable');assert.equal(promote.error,'unavailable');assert.equal(join.error,'unavailable');assert(issued.id);

  // Issuance does not look up the address or disclose a block. The two
  // earlier codes cannot be used. A fresh one after the unblock can.
  const [oldResult,recentResult,next]=(await race('wait_for_unblock',hold(`public.harmonious_block('${guest}','${owner}',false)`),[
    query(guest,'join',old),query(guest,'join',{...fresh,invitationId:issued.id}),query(owner,'invite',{...after,...newer})])).map(JSON.parse);
  assert.equal(oldResult.error,'unavailable');assert.equal(recentResult.error,'unavailable');assert(next.id);
  assert.equal((await run(guest,'join',{...newer,invitationId:next.id})).communityId,after.communityId);

  // A stale block form cannot identify an author who just withdrew the map.
  const [withdrawn]=await race('wait_for_withdrawal',`do $$ begin
     perform 1 from public.harmonious_communities where id='${first.communityId}' for update;
     update public.harmonious_community_records set content=content||'{"visibility":"private"}'::jsonb where id='${map.id}';end $$`,
    [`set role service_role;select ${block};`]);
  assert.equal(withdrawn,'PT404');
  const retained=await rehearseRetained(db,race);
  assert.equal(await db.sql("select deadlocks from pg_stat_database where datname=current_database();"),'0');
  return {version,rejectedAfterBlock:3,suppressedAfterUnblock:2,freshAdmissions:1,rejectedAfterWithdrawal:1,retained,deadlocks:0};
});
console.log(JSON.stringify(result));
