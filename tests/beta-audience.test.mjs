import assert from 'node:assert/strict';
import {fixture,alice,bob,outsider,caps} from './facilitation-fixture.mjs';
import {accountKey} from '../dist/account-model.mjs';
import {createOwnedMap,endorseNodes,transferNodes} from '../dist/adoption.mjs';
import {definitionReference,definitionReferenceText,makeDefinition} from '../dist/definitions.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,questionnaireAnswers,questionnaireRatingLabel,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';
import {handleAccountAPI,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';

// Use the migrated database and scoped Worker reads. The new member has no
// account, session or profile at the time the maps and messages are created.
const f=await fixture(),{db,store,env}=f;
const later={id:crypto.randomUUID(),name:'Casey'};
const save=async(actor,fn)=>saveAccountChanges(store,actor.id,await f.changes(actor,fn));
const read=(actor,config=env)=>{
  const auth=new AccountAuth(config,async url=>{
    assert(actor);assert.equal(url,config.SUPABASE_URL+'/auth/v1/user');
    return Response.json({id:actor.id,email:'casey@example.invalid',email_confirmed_at:'2026-12-16T12:00:00Z',user_metadata:{display_name:actor.name}});
  });
  const headers={'X-Harmonious-Capabilities':caps+',questionnaire-v1,philosophy-v1,map-deletion-v1,large-library-v1,large-roster-v1,scoped-records-v1'};
  if(actor)headers.cookie=auth.cookieNames()[0]+'=fixture';
  return handleAccountAPI(new Request(config.APP_ORIGIN+'/api/workspace',{headers}),config,{auth,store});
};
const own=(ws,actor)=>ws.maps.find(m=>m.ownerId===actor.id);
const byId=(ws,id)=>ws.maps.find(m=>m.id===id);
const note='Rating explanation on the original map',copied='Wording shared on a second map';
const draft='Private draft response',unquoted='An unused private definition',pinned='A quoted definition';
const question='A question for Alice alone';
let originalId,secondId,privateId,placementId,sourceId,copyId;
try{
  await save(alice,ws=>{
    const original=own(ws,alice);
    originalId=original.id;
    submitQuestionnaire(startQuestionnaire(original),{
      4:{rating:4,note},5:{rating:3},6:{rating:2},9:{rating:5,note:copied}
    });
    sourceId=original.nodes.find(n=>n.questionnaireItem===4).id;
    copyId=original.nodes.find(n=>n.questionnaireItem===9).id;
    const unfinished=createOwnedMap(ws,{ownerId:alice.id,name:'An unfinished map'});
    privateId=unfinished.id;
    saveQuestionnaireDraft(startQuestionnaire(unfinished),{2:{note:draft}});
  });
  const visibility=value=>save(alice,ws=>{byId(ws,originalId).visibility=value;});
  await visibility('shared');
  const target={type:'node',mapId:originalId,nodeId:sourceId};
  await save(alice,ws=>{
    const definition=makeDefinition(ws,{type:'definition',title:'Fairness',body:pinned},alice.id);
    ws.definitions.push(definition,makeDefinition(ws,{type:'definition',title:'Access',body:unquoted},alice.id));
    const refs=[definitionReference(definition)];
    ws.discussions.push(makeDiscussion(ws,{kind:'context',action:'context',target,
      definitionRefs:refs,body:definitionReferenceText(refs)},alice.id));
  });
  await save(bob,ws=>{
    const second=own(ws,bob);
    second.visibility='shared';secondId=second.id;
    transferNodes(ws,{sourceMapId:originalId,nodeIds:[copyId],targetMapId:secondId,mode:'copy'});
    const placement=createOwnedMap(ws,{ownerId:bob.id,name:'Private co-sign placement'});
    placement.visibility='private';placementId=placement.id;
    endorseNodes(ws,{participantId:bob.id,sourceMapId:originalId,anchorId:sourceId,
      nodeIds:[sourceId],targetMapId:placementId}).method='authenticated';
  });
  const {comparisonThread:thread}=await startAccountComparison(store,bob.id,{aMapId:originalId,bMapId:secondId});
  await save(bob,ws=>ws.discussions.push(makeDiscussion(ws,{kind:'interaction',action:'request_explanation',
    comparisonId:thread.id,target,body:question,interaction:{mode:'inquiry',options:[]}},bob.id)));
  const alert=(await handleActivity(store,alice,'list')).items.find(item=>item.body===question);
  assert(alert,'The intended recipient has the message in Activity');

  assert.equal((await read(null)).status,401);
  await db.exec('reset role');
  await db.query('insert into auth.users values ($1)',[later.id]);
  await db.exec('set role service_role');
  const invitedOnly={...env,SIGNUP_MODE:'invite',BETA_INVITE_EMAILS:'another@example.invalid'};
  assert.equal((await read(later,invitedOnly)).status,403);
  async function checkAudience(shared){
    const response=await read(later);assert.equal(response.status,200);
    const data=await response.json(),ws=data.workspace,serialized=JSON.stringify(data);
    assert.equal(own(ws,later).visibility,'private');
    assert.deepEqual(ws.participants.find(p=>p.id===outsider.id),outsider,'Even private-only members have visible display names');
    assert.equal(ws.definitions.length,0);
    assert.equal(ws.comparisonThreads.length,0);
    const secrets={thread:thread.id,question,message:alert.route.entry,privateId,draft,unquoted,placementId};
    for(const [key,value] of Object.entries(secrets))
      assert(!serialized.includes(value),'The new member received private data in '+key);
    assert.deepEqual((await handleActivity(store,later,'list')).items,[]);
    await assert.rejects(()=>handleActivity(store,later,'open',{id:alert.id}),e=>e.status===404);

    // A copy can retain the rating as text and the original note. It is
    // independent of Alice's sharing choice and does not score Bob's map.
    const copy=byId(ws,secondId).nodes.find(n=>n.copiedFrom?.nodeId===copyId);
    assert.equal(copy.details,copied);
    assert.equal(copy.summary,questionnaireRatingLabel(5));
    assert.equal(copy.copiedFrom.mapId,originalId);
    assert.equal(copy.questionnaireItem,undefined);
    assert.equal(copy.questionnaireRating,undefined);
    const map=byId(ws,originalId);
    if(!shared){
      assert.equal(map,undefined);
      assert(!serialized.includes(note)&&!serialized.includes(pinned));
      assert.equal(ws.endorsements.length,0);
      return;
    }
    assert.equal(map.person,alice.name);
    const answers=questionnaireAnswers(map);
    assert.equal(answers[4].note,note);
    assert.equal(answers[4].rating,4);
    assert(scoreQuestionnaire(answers).plottable);
    assert.deepEqual(ws.discussions.map(r=>r.kind),['context']);
    assert.equal(ws.discussions[0].definitionRefs[0].body,pinned);
    const [sign]=ws.endorsements;
    assert.equal(sign.participantId,bob.id);
    assert.equal(sign.entries[0].targetMapId,null);
    assert.equal(sign.entries[0].targetNodeId,null);
    const key=accountKey('map',originalId);
    assert(!data.ownedKeys.includes(key));
    assert(!Object.hasOwn(data.revisions,key));
  }
  await checkAudience(true);
  // A mode change gates account access. It never narrows the list of maps
  // within an account or asks the authors to opt in again.
  assert.equal((await read(later,invitedOnly)).status,403);
  const invited=await read(later,{...invitedOnly,BETA_INVITE_EMAILS:'casey@example.invalid'});
  assert.equal(invited.status,200);
  assert.equal(byId((await invited.json()).workspace,originalId).visibility,'shared');
  // Even with an up-to-date change prepared by its owner, the reader cannot write the map.
  const changes=await f.changes(alice,ws=>{byId(ws,originalId).name='Renamed by Alice';});
  await assert.rejects(()=>saveAccountChanges(store,later.id,changes),e=>e.status===403);
  await visibility('private');await checkAudience(false);
  await visibility('shared');await checkAudience(true);
}finally{await db.close();}
console.log('Later beta member access to prior shares, attributions, independent copies, private history, withdrawal and re-sharing passed.');
