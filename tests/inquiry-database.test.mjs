import assert from 'node:assert/strict';
import {communityFixture} from './community-fixture.mjs';
import {edit,view,addNode} from './accounts.test.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {communityScope} from '../worker/community-policy.mjs';
import {makeDefinition,definitionReference,definitionReferenceText} from '../dist/definitions.mjs';
import {makeDiscussion,discussionHealth} from '../dist/discussion.mjs';
import {optionsForClassification} from '../dist/interaction-grammar.mjs';

// Exercise the two service-only database write paths directly, without the
// Worker's own prior validation. All records live inside this PGlite fixture.
const {db,alice,bob,oak,beta,store}=await communityFixture();
function sourceOf(ws,owner){
  const map=ws.maps.find(m=>m.ownerId===owner);
  return {type:'node',mapId:map.id,nodeId:map.nodes.find(n=>n.parent!==null).id};
}
function attach(ws,owner,old=null){
  const definition=makeDefinition(ws,{type:'definition',title:'Street',body:old?'A residential road.':'A public road.'},owner);
  ws.definitions.push(definition);
  const refs=[definitionReference(definition)];
  const context=makeDiscussion(ws,{kind:'context',action:'context',target:sourceOf(ws,owner),
    definitionRefs:refs,body:definitionReferenceText(refs)},owner,old);
  ws.discussions=ws.discussions.filter(d=>d.id!==context.id).concat(context);
  return context;
}
async function exercise(ws,asker,owner,save,read){
  const source=sourceOf(ws,owner);
  const send=(action,options,body='',parent=null)=>makeDiscussion(ws,{
    kind:'interaction',action,comparisonId:ws.comparisonThreads[0].id,body,
    target:parent?{type:'entry',entryId:parent.id}:source,interaction:{mode:'inquiry',options}
  },parent?owner:asker);
  const accept=async value=>{
    await save(value);
    ws.discussions=ws.discussions.filter(d=>d.id!==value.id).concat(value);
  };
  const reject=async(value,patch,code='PT400')=>{
    const altered=structuredClone(value);
    patch(altered,altered.interaction);
    await assert.rejects(save(altered),e=>e.code===code);
  };

  const reason=send('request_reason',['reason','assumption','change_mind']);
  const [attachment]=reason.sourceSnapshots[0].definitions;
  assert.match(attachment.body,/residential road/);
  await reject(reason,r=>r.sourceSnapshots[0].definitions[0].version=attachment.version===1?2:1,'PT409');
  await reject(reason,(_,m)=>m.options.reverse());
  await reject(reason,(_,m)=>m.options.push('assumption'));
  await reject(reason,(_,m)=>m.options=['reason']);
  await reject(reason,(_,m)=>m.version=4);
  await reject(reason,(_,m)=>m.signals=[{optionId:'assumption',tag:'Logical'}]);
  await reject(reason,(_,m)=>m.recipientId=asker,'PT403');
  await reject(reason,(_,m)=>m.classification.frame='goal','PT409');
  await accept(reason);
  const example=send('request_explanation',['term','example','exception','other']);
  await accept(example);
  const ordinary=send('respond',['answer'],'An everyday example.',example);
  assert.equal(ordinary.interaction.version,4);
  await reject(ordinary,(_,m)=>{m.version=8;m.options=['accurate'];});
  await accept(ordinary);

  const check=send('request_explanation',['understanding'],'You mean all streets?');
  await reject(check,(_,m)=>m.options.unshift('example'));
  await reject(check,r=>r.body=' \t\n\u00a0');
  await reject(check,r=>r.sourceSnapshots[0].wording.title='Different wording','PT409');
  await accept(check);
  const correction=send('respond',['partly_accurate'],'Only residential streets.',check);
  await reject(correction,(_,m)=>{m.version=4;m.options=['answer'];});
  await reject(correction,(_,m)=>m.options=['accurate','unsure']);
  await reject(correction,r=>r.body='');
  await reject(correction,(r,m)=>{m.options=['misunderstood'];r.body='\n';});
  await reject(correction,r=>r.sourceSnapshots[0].wording.body='Not their question','PT409');
  await accept(correction);
  if(attachment.version===1){
    const asOwner=structuredClone(ws);
    const original=asOwner.discussions.find(r=>r.id===attachment.id);
    original.version=2;
    for(const record of [check,correction]){
      assert.equal(discussionHealth(asOwner,record,{community:true}).state,'current');
      assert.equal(discussionHealth(asOwner,record).state,'changed');
    }
    assert.equal(original.version,2);
    original.body+=' Another meaning.';
    assert.equal(discussionHealth(asOwner,correction,{community:true}).state,'changed');
  }

  const stale=send('respond',['accurate'],'',check);
  const revised=makeDiscussion(ws,{...check,body:'You mean residential streets?'},asker,check);
  await reject(revised,(_,m)=>m.options=['example'],'PT409');
  await reject(revised,r=>r.history[0].body='Rewritten','PT409');
  await accept(revised);
  await reject(stale,()=>{},'PT409');
  await accept(send('respond',['unsure'],'',revised));
  await accept(send('respond',['accurate'],'',revised));
  const pending=send('respond',['misunderstood'],'Only residential streets with schools.',revised);
  await accept(makeDiscussion(ws,{...revised,status:'withdrawn'},asker,revised));
  await reject(pending,()=>{},'PT409');
  // The owner can still withdraw an earlier reply after the question goes away.
  await accept(makeDiscussion(ws,{...correction,status:'withdrawn'},owner,correction));
  const saved=await read();
  const byId=(a,b)=>a.id.localeCompare(b.id);
  const interactions=rows=>rows.filter(r=>r.kind==='interaction').sort(byId);
  assert.deepEqual(interactions(saved),interactions(ws.discussions),'Rejected writes leave no changes');
}
try{
  for(const action of ['request_reason','request_explanation','respond']){
    for(const targetType of ['node','edge','entry']){
      const c={targetType,parentAction:targetType==='entry'?'request_explanation':null};
      const {rows}=await db.query("select harmonious_argument_options($1::jsonb,$2,'8') options",[JSON.stringify(c),action]);
      assert.deepEqual(rows[0].options,optionsForClassification(c,action,8));
    }
  }
  const mapIds=[];
  for(const actor of [alice,bob])await edit(beta,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.visibility='shared';
    addNode(ws,actor,'Safer streets');
    mapIds.push(map.id);
  });
  await startAccountComparison(beta,alice.id,{aMapId:mapIds[0],bMapId:mapIds[1]});
  const {workspace:community}=await view(beta,alice);
  await edit(beta,bob,ws=>attach(ws,bob.id));
  await edit(beta,bob,ws=>attach(ws,bob.id,ws.discussions[0]));
  const {workspace:personal}=await view(beta,alice);
  assert.equal(personal.discussions[0].version,2,'Personal readers retain attachment versions');
  const changes=value=>JSON.stringify([{kind:'discussion',id:value.id,value,expectedRevision:value.version-1}]);
  await exercise(personal,alice.id,bob.id,
    async value=>db.query('select harmonious_commit($1,$2,$3)',[value.authorId,(await beta.snapshot()).revision,changes(value)]),
    async ()=>(await beta.snapshot()).records.filter(r=>r.kind==='discussion').map(r=>r.value));

  // Replica fixtures use fresh map, thread and membership IDs, so the same
  // assertions prove the community trigger resolves its own source records.
  const {rows:members}=await db.query("select id,account_id,permission_revision from harmonious_community_memberships where community_id=$1 order by role='owner' desc",[oak]);
  const put=(member,kind,value)=>db.query('insert into harmonious_community_records(community_id,membership_id,kind,id,content,revision) values($1,$2,$3,$4,$5,1)',[oak,member.id,kind,value.id,JSON.stringify(value)]);
  community.participants=members.map(({id})=>({id}));
  for(const [index,member] of members.entries()){
    const map=community.maps.find(m=>m.id===mapIds[index]);
    map.id=crypto.randomUUID();map.ownerId=member.id;
    await put(member,'map',map);
  }
  const [aMapId,bMapId]=community.maps.map(m=>m.id).sort();
  const thread={...community.comparisonThreads[0],id:crypto.randomUUID(),aMapId,bMapId,
    createdBy:members[0].id,participants:members.map(m=>m.id).sort()};
  community.comparisonThreads=[thread];
  await put(members[0],'comparison_thread',thread);
  // Unlike personal maps, the community projection conceals earlier
  // attachment versions. SQL must match the questioner's view exactly.
  const first=attach(community,members[1].id);
  await put(members[1],'discussion',first);
  const second=attach(community,members[1].id,first);
  await db.query("update harmonious_community_records set content=$1,revision=2 where community_id=$2 and kind='discussion' and id=$3",
    [JSON.stringify(second),oak,first.id]);
  const snapshot=await store.communitySnapshot(members[0].account_id,{communityId:oak,membershipId:members[0].id,
    permissionRevision:members[0].permission_revision});
  const projected=communityScope(snapshot,members[0].id).records.find(r=>r.id===second.id).value;
  assert.equal(projected.version,1);
  assert.deepEqual(projected.history,[]);
  community.discussions=[projected];
  await exercise(community,members[0].id,members[1].id,
    async value=>{
      const {id,account_id,permission_revision}=members.find(m=>m.id===value.authorId);
      await db.query('select harmonious_community_save($1,$2,$3,$4,harmonious_community_version($1,$2),$5)',
        [account_id,oak,id,permission_revision,changes(value)]);
    },
    async ()=>(await db.query("select content from harmonious_community_records where community_id=$1 and kind='discussion'",[oak])).rows.map(r=>r.content));
  console.log('Inquiry catalogs, request and feedback identity, stale source rejection, immutable history and withdrawals passed in personal and community storage.');
}finally{await db.close();}
