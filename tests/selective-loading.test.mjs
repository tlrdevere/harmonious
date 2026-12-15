import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {fixture,alice,bob,organizer,outsider} from './facilitation-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {accountWorkspace,deleteAccountMap,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {projectAccountWorkspace} from '../worker/account-policy.mjs';
import {createOwnedMap,endorseNodes,transferNodes} from '../dist/adoption.mjs';
import {makeDefinition,definitionReference,definitionReferenceText} from '../dist/definitions.mjs';
import {recordComparison} from '../dist/workspace.mjs';
import {argumentNodeRef,saveArgumentNode,saveArgumentEdge} from '../dist/argument.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const f=await fixture(),{db,store}=f;
// Build expected views from the original complete RPC. Account endpoints must
// work even when that RPC is unavailable.
const scoped={...store,snapshot:()=>assert.fail('Unexpected installation-wide read')};
const save=async(actor,change)=>saveAccountChanges(scoped,actor.id,await f.changes(actor,change));
const map=(ws,id)=>ws.maps.find(m=>m.id===id);
const visibility=(actor,id,value)=>save(actor,ws=>{map(ws,id).visibility=value;});
async function parity(actor,options={}){
  const all=await store.snapshot(),selected=await store.accountSnapshot(actor.id);
  assert.equal(selected.revision,all.revision);
  if(actor!==outsider){
    assert(!selected.records.some(r=>r.ownerId===outsider.id&&r.kind!=='profile'),
      'Unrelated private records must stay in PostgreSQL');
  }
  const expected=projectAccountWorkspace(all,actor.id,options);
  // Avoid constructing a giant text diff if the large library case regresses.
  const compare=(actual,label)=>{
    if(expected.workspace.definitions.length>100)assert(isDeepStrictEqual(actual,expected),label);
    else assert.deepEqual(actual,expected);
  };
  compare(projectAccountWorkspace(selected,actor.id,options),'SQL projection differs from the original view');
  if(!options.facilitated){
    const {actor:identity,...actual}=await accountWorkspace(scoped,actor);
    assert.equal(identity.id,actor.id);
    compare(actual,'Endpoint returned different records or revisions');
  }
  return expected.workspace;
}

try{
  // The actor is supplied by the authenticated Worker, never by a browser
  // with a direct RPC grant. Unknown accounts cannot request a snapshot.
  const sql="select public.harmonious_account_snapshot($1,'[]'::jsonb)";
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(()=>db.query(sql,[alice.id]),e=>e.code==='42501');
    await assert.rejects(()=>db.query("select public.harmonious_signer_state($1,'{}','{}')",[alice.id]),e=>e.code==='42501');
  }
  await db.exec('set role service_role');
  for(const id of [null,crypto.randomUUID()]){
    await assert.rejects(()=>db.query(sql,[id]),e=>e.code==='PT403');
  }
  for(const input of [null,{},Array(501).fill({})]){
    await assert.rejects(()=>db.query('select public.harmonious_account_snapshot($1,$2)',
      [alice.id,JSON.stringify(input)]),e=>e.code==='PT400');
  }

  // A participant outside the comparison has an unrelated private library.
  await save(outsider,ws=>{addNode(ws,outsider,'Private unrelated notes');});
  const foreign=(await store.snapshot()).records.find(r=>r.kind==='map'&&r.ownerId===outsider.id);
  const before=await store.snapshot();
  const collision={kind:'map',id:foreign.id,expectedRevision:foreign.revision,value:{...foreign.value,ownerId:alice.id}};
  const probe=await store.accountSnapshot(alice.id,[collision]);
  assert(!JSON.stringify(probe).includes('Private unrelated notes'));
  await assert.rejects(()=>saveAccountChanges(scoped,alice.id,[collision]),e=>e.status===403);
  assert.deepEqual(await store.snapshot(),before);

  // Record a facilitated contribution, then publish a later version directly.
  // Peers see the audit attribution and a redacted first wording.
  const grant={participantId:alice.id,expectedVersion:0,attested:true};
  await f.command(organizer,'grant',grant);
  let a,b,targetId,questionnaireId;
  const changes=await f.changes(alice,ws=>{
    a={type:'node',mapId:ws.maps[0].id,nodeId:addNode(ws,alice,'Unpublished first wording').id};
  });
  await f.command(organizer,'record',{participantId:alice.id,grantVersion:1,method:'directed',attested:true,changes});
  await save(alice,ws=>{
    const source=map(ws,a.mapId);
    source.nodes.find(n=>n.id===a.nodeId).title='Better access to schools';
    source.visibility='shared';
    const d=makeDefinition(ws,{type:'definition',title:'Access',body:'A safe route to school.'},alice.id);
    ws.definitions.push(d);
    const refs=[definitionReference(d)];
    ws.discussions.push(makeDiscussion(ws,{kind:'context',action:'context',target:a,
      definitionRefs:refs,body:definitionReferenceText(refs)},alice.id));
  });
  const reader=await parity(bob);
  assert(reader.facilitationHistory.some(r=>r.recordId===a.mapId));
  assert.equal(reader.ideas[0].versions[0].redacted,true);
  assert(!JSON.stringify(reader).includes('Unpublished first wording'));
  assert.equal(reader.definitions.length,0);
  assert.equal(reader.discussions[0].definitionRefs[0].body,'A safe route to school.');

  // The source owner needs the co-sign health but must never receive the
  // signer's private target ID or adapted wording.
  await save(bob,ws=>{
    const source=ws.maps.find(m=>m.ownerId===bob.id);
    source.visibility='shared';
    b={type:'node',mapId:source.id,nodeId:addNode(ws,bob,'A shorter journey').id};
    const target=createOwnedMap(ws,{ownerId:bob.id,name:'Private placements'});
    target.visibility='private';
    targetId=target.id;
    endorseNodes(ws,{participantId:bob.id,sourceMapId:a.mapId,anchorId:a.nodeId,
      nodeIds:[a.nodeId],targetMapId:target.id}).method='authenticated';
  });
  const entry=async()=>{
    const ws=await parity(alice);
    assert(!JSON.stringify(ws).includes(targetId));
    assert(!JSON.stringify(ws).includes('Private adaptation'));
    return ws.endorsements[0].entries[0];
  };
  assert.equal((await entry()).serverIssue,null);
  await save(bob,ws=>{map(ws,targetId).nodes.find(n=>n.parent!==null).title='Private adaptation';});
  assert.equal((await entry()).serverIssue,'Personal version changed');
  assert(!JSON.stringify(await store.accountSnapshot(alice.id)).includes('Private adaptation'));

  const pair={aMapId:a.mapId,bMapId:b.mapId};
  const {comparisonThread:thread}=await startAccountComparison(scoped,bob.id,pair);
  await save(bob,ws=>{
    ws.comparisons.push(recordComparison(ws,{...pair,aNodeId:a.nodeId,bNodeId:b.nodeId,
      question:'What should improve?',questionStatus:'matched',answerStatus:'aligned'},null,bob.id));
  });
  await save(alice,ws=>{
    const proposal=ws.comparisons[0];
    ws.comparisons[0]=recordComparison(ws,{...proposal,notes:'Also agreed'},proposal,alice.id);
    const context={comparisonId:thread.id,proposalId:ws.comparisons[0].id,proposalRevision:1};
    const node=saveArgumentNode(ws,{...context,kind:'ground',title:'Distance matters'},alice.id);
    ws.argumentNodes.push(node);
    ws.argumentEdges.push(saveArgumentEdge(ws,{...context,from:argumentNodeRef(ws,node.id),
      to:{type:'source',side:'a'},relation:'supports'},alice.id));
    const q=createOwnedMap(ws,{ownerId:alice.id,name:'Questionnaire'});
    questionnaireId=q.id;
    submitQuestionnaire(startQuestionnaire(q),{4:{rating:4,note:'Private travel note'}});
  });
  assert.equal((await parity(bob)).argumentEdges.length,1);
  assert.equal((await parity(outsider)).comparisons.length,0);
  assert(!JSON.stringify(await parity(alice,{facilitated:true})).includes('Private travel note'));

  // The questionnaire is a third source outside the comparison. Withdrawing
  // it must hide a direct co-sign as well as a citation and its reply.
  await visibility(alice,questionnaireId,'shared');
  let cited;
  await save(alice,ws=>{
    const nodeId=map(ws,questionnaireId).nodes.find(n=>n.questionnaireItem===4).id;
    cited=makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action:'offer_reason',
      target:b,body:'A relevant example',interaction:{mode:'inquiry',options:[],
        reference:{type:'node',mapId:questionnaireId,nodeId}}},alice.id);
    ws.discussions.push(cited);
  });
  await save(bob,ws=>{
    const answer=map(ws,questionnaireId).nodes.find(n=>n.questionnaireItem===4);
    endorseNodes(ws,{participantId:bob.id,sourceMapId:questionnaireId,
      anchorId:answer.id,nodeIds:[answer.id]}).method='authenticated';
    ws.discussions.push(makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action:'respond',
      target:{type:'entry',entryId:cited.id},body:'Thank you',interaction:{mode:'inquiry',options:['accept']}},bob.id));
  });
  const shared=await parity(bob);
  assert(shared.endorsements.some(e=>e.sourceMapId===questionnaireId));
  assert.equal(shared.discussions.filter(d=>d.comparisonId===thread.id).length,2);
  await visibility(alice,questionnaireId,'private');
  const hidden=await parity(bob);
  assert(!hidden.endorsements.some(e=>e.sourceMapId===questionnaireId));
  assert(!hidden.discussions.some(d=>d.comparisonId===thread.id));
  assert(!JSON.stringify(hidden).includes('Private travel note'));
  await visibility(alice,questionnaireId,'shared');
  assert.deepEqual((await parity(bob)).discussions,shared.discussions);

  // Two people sign the same linked wording. Only the original author knows
  // the later private version, so their co-sign health must differ.
  let linked;
  await save(bob,ws=>{
    linked=transferNodes(ws,{sourceMapId:a.mapId,targetMapId:b.mapId,
      nodeIds:[a.nodeId],mode:'linked'}).mapping.get(a.nodeId);
  });
  for(const actor of [alice,organizer])await save(actor,ws=>{
    endorseNodes(ws,{participantId:actor.id,sourceMapId:b.mapId,anchorId:linked,nodeIds:[linked]}).method='authenticated';
  });
  await visibility(alice,a.mapId,'private');
  await save(alice,ws=>{map(ws,a.mapId).nodes.find(n=>n.id===a.nodeId).title='Later private wording';});
  const publicView=await parity(outsider);
  assert(!JSON.stringify(publicView).includes('Later private wording'));
  const issue=actor=>publicView.endorsements.find(e=>e.participantId===actor.id).entries[0].serverIssue;
  assert.equal(issue(alice),'Wording changed');
  assert.equal(issue(organizer),null);

  // The creator keeps personal comparison history and an unavailable source.
  // Both authors can still save unrelated work with the private source absent.
  const unavailable=await parity(bob);
  assert.equal(map(unavailable,a.mapId).unavailable,true);
  assert.equal(unavailable.comparisons.length,1);
  await save(bob,ws=>{map(ws,b.mapId).name='A new route';});
  await save(alice,ws=>{map(ws,a.mapId).name='Private revision';});
  const source=(await store.snapshot()).records.find(r=>r.kind==='map'&&r.id===a.mapId);
  await deleteAccountMap(scoped,alice,{id:source.id,expectedRevision:source.revision});
  assert.equal(map(await parity(bob),a.mapId).unavailable,true);
  await parity(alice);

  // One author's bank is full at 2,000 definitions. A different author
  // can still add a first entry and edit a map.
  const sample=makeDefinition(await parity(outsider),{type:'definition',title:'Distance',body:'Length of the route.'},outsider.id);
  await db.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
    select 'definition','private-'||n,$1,1,$2::jsonb||jsonb_build_object('id','private-'||n)
    from generate_series(1,2000) n`,[outsider.id,JSON.stringify(sample)]);
  const edits=await f.changes(bob,ws=>{
    map(ws,b.mapId).name='School routes';
    ws.definitions.push(makeDefinition(ws,{type:'definition',title:'Route',body:'A path between two places.'},bob.id));
  });
  await saveAccountChanges(scoped,bob.id,edits);
  assert.equal((await saveAccountChanges(scoped,bob.id,edits)).replayed,true);
  assert.equal((await parity(bob)).definitions.length,1);
  assert.equal((await parity(outsider)).definitions.length,2000);
}finally{
  await db.close();
}
console.log('Selective loading preserves account views, co-signs, history, questionnaire consent and author-scoped saves.');
