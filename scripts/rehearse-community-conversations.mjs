// Phases 5E, 5G and 7. Race independent PostgreSQL 17 sessions against disposable
// fictional records. No hosted API, participant export or delivery service.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {exampleMap} from '../dist/data.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {counterpartUnlinkInput} from '../dist/counterparts.mjs';
import {startComparisonThread} from '../dist/workspace.mjs';

const understanding=process.argv.includes('--understanding');
const group=randomUUID(),admit=(name,actor=randomUUID())=>({actor,id:randomUUID(),name});
const alice=admit('Alice'),bob=admit('Bob'),third=admit('Lee'),people=[alice,bob,third];
const args=p=>`'${p.actor}','${group}','${p.id}',1`;
const json=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
const row=(kind,value,expectedRevision=0)=>({kind,value,id:value.id,expectedRevision});
const message=(v,eventType,recipientId=v.interaction?.recipientId)=>({...row('discussion',v),event:{eventType,recipientId}});
const batch=(p,view,...changes)=>`${args(p)},${view.revision},${json(changes)}`;
const save=(...input)=>`set role service_role; select public.test_save(${batch(...input)});`;
const hold=expr=>`set local role service_role; do $$begin perform ${expr};end $$`;
const pairRows=page=>page.records.filter(r=>['comparison_thread','discussion'].includes(r.kind));
const mapEdit=(map,rev,visibility)=>row('map',{...map,visibility},rev);
const ws={participants:people.map(({id,name})=>({id,name})),maps:[],ideas:[],discussions:[],comparisonThreads:[]};
function addNode(map,title){
  const node={...exampleMap().find(n=>n.parent!==null),id:'node-'+randomUUID(),title};
  map.nodes.push(node);
  synchronizeIdeas(ws,map);
  return {type:'node',mapId:map.id,nodeId:node.id};
}

const result=await withRecoverySandbox(async({source:db})=>{
  const {version,race,schema}=await prepareCommunitySandbox(db);
  assert(schema.some(m=>m.name==='community_conversations'));
  if(understanding)assert(schema.some(m=>m.name==='inquiry_checks'));
  await db.sql(`insert into auth.users(id) values ${people.map(p=>`('${p.actor}')`).join(',')};
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Reader') from auth.users;
    insert into public.harmonious_communities(id,name) values ('${group}','Oak');
    insert into public.harmonious_community_memberships(community_id,id,account_id,role) values
      ${people.map(p=>`('${group}','${p.id}','${p.actor}','${p===alice?'owner':'member'}')`).join(',')};
    create function public.test_save(uuid,uuid,uuid,bigint,bigint,jsonb) returns text
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_save($1,$2,$3,$4,$5,$6)::text;
      exception when sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
      end $$;`);
  const call=async expr=>JSON.parse(await db.sql(`set role service_role; select ${expr};`));
  const view=p=>call(`public.harmonious_community_workspace(${args(p)})`);
  const alerts=async p=>(await call(`public.harmonious_community_activity(${args(p)},'snapshot','{}')`)).events;
  const apply=async(p,...changes)=>JSON.parse(await db.sql(save(p,await view(p),...changes)));
  const assertHidden=async p=>{
    assert.deepEqual(pairRows(await view(p)),[]);
    assert.deepEqual(await alerts(p),[]);
  };
  const counts=()=>call(`jsonb_build_array(
    (select count(*) from public.harmonious_community_records where kind='comparison_thread'),
    (select count(*) from public.harmonious_community_records where kind='discussion'),
    (select count(*) from public.harmonious_community_events))`);
  const a=createOwnedMap(ws,{name:'Map A',ownerId:alice.id}),b=createOwnedMap(ws,{name:'Map B',ownerId:bob.id});
  const target=addNode(b,'Clean water matters.');
  await apply(alice,mapEdit(a,0,'private'));
  await apply(bob,mapEdit(b,0,'private'),row('idea',ws.ideas[0]));
  a.visibility=b.visibility='shared';
  await apply(alice,row('map',a,1));
  await apply(bob,row('map',b,1));

  // Each participant starts from their own side. Only one identity wins.
  const starts=[startComparisonThread({...ws,comparisonThreads:[]},a.id,b.id,alice.id),
    startComparisonThread({...ws,comparisonThreads:[]},b.id,a.id,bob.id)];
  const lock=`do $$begin perform 1 from public.harmonious_communities where id='${group}' for update;end $$`;
  const outcomes=await race('start_pair',lock,[
    save(alice,await view(alice),row('comparison_thread',starts[0])),
    save(bob,await view(bob),row('comparison_thread',starts[1]))]);
  assert.equal(outcomes.filter(r=>r==='PT409').length,1);
  const thread=starts[outcomes.findIndex(r=>r!=='PT409')];
  ws.comparisonThreads.push(thread);
  for(const p of [alice,bob])assert.deepEqual(pairRows(await view(p)).map(r=>r.value),[thread]);
  await assertHidden(third);

  // Two in-flight versions of one request must leave exactly one question
  // and one notification, even after a stale or repeated write.
  const question=()=>makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',target,
    action:understanding?'request_explanation':'request_reason',
    body:understanding?'You mean that only households need safe water.':'Why does this matter?',
    interaction:{mode:'inquiry',options:[understanding?'understanding':'reason']}},alice.id);
  const inquiry=question(),request=message(inquiry,'inquiry');
  const post=save(alice,await view(alice),request);
  const writes=await race('same_question',lock,[post,post]);
  assert.equal(writes.filter(r=>r==='PT409').length,1);
  assert.equal(await db.sql(save(alice,await view(alice),request)),'PT409');
  assert.deepEqual(await counts(),[1,1,1]);
  assert.deepEqual((await alerts(bob)).map(e=>e.recordId),[inquiry.id]);
  ws.discussions.push(inquiry);
  const cited=addNode(b,'Everyone needs access to a safe supply.');
  const reply=makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action:'respond',
    target:{type:'entry',entryId:inquiry.id},body:understanding?'I also mean schools and workplaces.':'Here is my reasoning.',
    interaction:{mode:'inquiry',options:[understanding?'partly_accurate':'answer'],reference:cited}},bob.id);
  const answer=message(reply,'respond');
  const withNode=[row('map',b,2),row('idea',ws.ideas.at(-1))];

  // Invalid delivery after writing the node must roll the whole batch back.
  const bad=structuredClone(answer);
  bad.event.recipientId=third.id;
  const pending=await view(bob);
  assert.equal(await db.sql(save(bob,pending,...withNode,bad)),'PT403');
  assert.deepEqual(await view(bob),pending);
  assert.deepEqual(await counts(),[1,1,1]);

  // A reply can add a node to the author's shared map. If the recipient
  // withdraws or blocks first, no part of that combined save may survive.
  // Inspect storage directly because a hidden row could still be present.
  const replyState=()=>call(`jsonb_build_object(
    'mapRevision',(select revision from public.harmonious_community_records where kind='map' and id='${b.id}'),
    'nodes',(select count(*) from public.harmonious_community_records, jsonb_array_elements(content->'nodes') node
      where kind='map' and id='${b.id}' and node->>'id'='${cited.nodeId}'),
    'ideas',(select count(*) from public.harmonious_community_records where kind='idea' and id='${withNode[1].id}'),
    'replies',(select count(*) from public.harmonious_community_records where kind='discussion' and id='${reply.id}'),
    'alerts',(select count(*) from public.harmonious_community_events where record_id='${reply.id}'),
    'thirdPartyAlerts',(select count(*) from public.harmonious_community_events where recipient_id='${third.id}'))`);
  const unchanged={mapRevision:2,nodes:0,ideas:0,replies:0,alerts:0,thirdPartyAlerts:0};
  const postReply=async()=>save(bob,await view(bob),...withNode,answer);
  const rejectReply=async(label,change)=>{
    assert.deepEqual(await race(label,hold(change),[await postReply()]),['PT409']);
    assert.deepEqual(await replyState(),unchanged);
    assert.equal(await db.sql(await postReply()),'PT403');
    assert.deepEqual(await replyState(),unchanged);
    assert.deepEqual(await counts(),[1,1,1]);
    assert.deepEqual(await alerts(alice),[]);
    await assertHidden(bob);
    await assertHidden(third);
  };
  await rejectReply('withdraw_before_reply',
    `public.harmonious_community_save(${batch(alice,await view(alice),mapEdit(a,2,'private'))})`);
  await apply(alice,mapEdit(a,3,'shared'));
  await rejectReply('block_before_reply',`public.harmonious_block('${alice.actor}','${bob.actor}',true)`);
  await call(`public.harmonious_block('${alice.actor}','${bob.actor}',false)`);

  // With access restored, the exact same reply must commit once.
  await apply(bob,...withNode,answer);
  assert.deepEqual(await replyState(),{mapRevision:3,nodes:1,ideas:1,replies:1,alerts:1,thirdPartyAlerts:0});
  assert.deepEqual(await counts(),[1,2,2]);
  assert.deepEqual((await alerts(alice)).map(e=>e.recordId),[reply.id]);
  if(understanding){
    const saved=pairRows(await view(alice)).find(r=>r.id===reply.id).value;
    assert.equal(saved.interaction.version,8);
    assert.equal(saved.interaction.options[0],'partly_accurate');
    assert.equal(saved.sourceSnapshots[0].wording.body,inquiry.body);
    assert.deepEqual(saved.interaction.reference.target,cited);
  }
  const observer=await view(third);
  assert(observer.records.some(r=>r.id===b.id&&r.value.nodes.some(n=>n.id===cited.nodeId)));
  await assertHidden(third);

  // A new question arrives as its target map is made private. The waiting
  // transaction conflicts. A fresh attempt cannot use a now-hidden pair.
  const next=message(question(),'inquiry');
  const ask=async()=>save(alice,await view(alice),next);
  const withdraw=`public.harmonious_community_save(${batch(bob,await view(bob),mapEdit(b,3,'private'))})`;
  assert.deepEqual(await race('pair_withdraw',hold(withdraw),[await ask()]),['PT409']);
  assert.equal(await db.sql(await ask()),'PT403');
  await assertHidden(alice);
  assert.deepEqual(await alerts(bob),[]);
  assert.deepEqual(await counts(),[1,2,2]);
  await apply(bob,mapEdit(b,4,'shared'));

  // Blocking the author and later ending the recipient's membership must
  // close access even for a writer who still belongs to the community.
  const block=`public.harmonious_block('${bob.actor}','${alice.actor}',true)`;
  assert.deepEqual(await race('pair_block',hold(block),[await ask()]),['PT409']);
  assert.equal(await db.sql(await ask()),'PT403');
  await assertHidden(alice);
  await assertHidden(bob);
  await call(`public.harmonious_block('${bob.actor}','${alice.actor}',false)`);
  assert.equal(pairRows(await view(alice)).length,3);

  // Removing one node must not make it impossible to unlink its recorded
  // counterpart. An unlink still needs the exact original endpoints.
  const other=addNode(a,'Safe drinking water is important.');
  const link=makeDiscussion(ws,{comparisonId:thread.id,kind:'correspondence',action:'counterpart_link',target,other},alice.id);
  await apply(alice,row('map',a,4),row('idea',ws.ideas.at(-1)),message(link,'counterpart_linked',bob.id));
  ws.discussions.push(link);
  a.nodes=a.nodes.filter(n=>n.id!==other.nodeId);
  await apply(alice,row('map',a,5));
  const receipt=makeDiscussion(ws,counterpartUnlinkInput(ws,thread.id,other,target),bob.id);
  const unlink=message(receipt,'counterpart_unlinked',alice.id);
  const unrelated=structuredClone(unlink);
  unrelated.value.other=cited;
  assert.equal(await db.sql(save(bob,await view(bob),unrelated)),'PT403');
  await apply(bob,unlink);
  await assertHidden(third);
  const remove={communityId:group,membershipId:alice.id,permissionRevision:1,targetId:bob.id,targetRevision:1};
  const end=`public.harmonious_community_membership('${alice.actor}','remove',${json(remove)})`;
  assert.deepEqual(await race('pair_end',hold(end),[await ask(),save(bob,await view(bob),answer)]),['PT409','PT404']);
  assert.equal(await db.sql(await ask()),'PT403');
  await assertHidden(alice);
  const fresh=admit('Bob',bob.actor);
  await db.sql(`insert into public.harmonious_community_memberships(community_id,id,account_id)
    values ('${group}','${fresh.id}','${fresh.actor}');`);
  await assertHidden(fresh);
  assert.deepEqual(await counts(),[1,4,4]);
  assert.equal(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'),'0');
  return {version,...(understanding?{inquiryVersion:8}:{}),pairStarts:2,winningPairs:1,duplicateQuestions:0,duplicateEvents:0,invalidDeliveriesRolledBack:1,
    rejectedAfterWithdrawal:2,rejectedAfterBlock:2,partialReplies:0,repliesAfterRestoringAccess:1,
    rejectedAfterRemoval:2,unlinkedMissingSource:1,thirdPartyEvents:0,deadlocks:0};
});
console.log(JSON.stringify(result));
