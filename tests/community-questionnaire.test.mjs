import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {accountChanges,accountKey,mapFingerprint,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {validateWorkspace} from '../dist/workspace.mjs';
import {LOCAL_VERSION,QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';
import {
  PILOT_VERSION,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,addQuestionnaireAnswers,
  changeQuestionnaireAnswer,questionnaireAnswers,scoreQuestionnaire
} from '../dist/questionnaire-model.mjs';

const {db,env,owner,guest,third,outsider,store,auth}=await membershipFixture();
const oldClient='community-membership-v1,community-workspace-v1';
const pilotOnly=oldClient+',community-questionnaire-v1';
const capabilities=pilotOnly+','+QUESTIONNAIRE_CATALOG_CAPABILITY;
const version=PILOT_VERSION;
async function request(person,path,status=200,{body,method=body?'POST':'GET',headers,backend=store}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities,...headers}
  }),env,{store:backend,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,status,[person.name,method,path,data.error].join(' '));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const command=(person,action,args)=>request(person,'communities/'+action,200,{body:{actorId:person.id,...args}});
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const scope=g=>({communityId:g.communityId,...access(g)});
const target=g=>({targetId:g.membershipId,targetRevision:g.permissionRevision});
async function current(person,communityId){
  const {communities}=await request(person,'communities');
  return {person,communityId,...access(communities.find(g=>g.id===communityId))};
}
async function create(name){
  const {communityId}=await command(owner,'create',{name,purpose:'Explore our maps.',requestId:crypto.randomUUID()});
  return current(owner,communityId);
}
async function admit(group,person){
  const {code}=await command(owner,'invite',{...scope(group),email:person.email});
  const {invitationId}=await command(person,'preview',{code});
  await command(person,'join',{code,invitationId});
  return current(person,group.communityId);
}
const route=(g,action='workspace')=>'communities/'+g.communityId+'/'+action;
const read=(g,status,options)=>request(g.person,route(g)+'?'+new URLSearchParams(access(g)),status,options);
const setting=(enabled,revision)=>({version,enabled,revision});
const manage=(g,enabled,expectedRevision,status,options)=>request(g.person,route(g,'questionnaire'),status,
  {body:{...access(g),enabled,version,expectedRevision},...options});
const save=(g,changes,status=200,questionnaireRevision,options)=>request(g.person,route(g),status,
  {method:'PUT',body:{...access(g),changes,questionnaireRevision},...options});
const share=(g,mapId,visibility,expectedRevision,status)=>request(g.person,route(g,'sharing'),status,
  {body:{...access(g),mapId,visibility,expectedRevision}});
const revision=(view,id)=>view.revisions[accountKey('map',id)];
const mapIn=(view,id)=>view.workspace.maps.find(m=>m.id===id);
const without=(view,...values)=>{
  for(const value of values)assert(!JSON.stringify(view).includes(value),'Unexpected disclosure: '+value);
};
function changes({workspace,actor,ownedKeys,revisions},edit){
  const own=ws=>ownedAccountRecords(ws,actor.id,ownedKeys);
  const baseline=new Map(own(workspace).map(r=>[accountKey(r.kind,r.id),r.value]));
  const candidate=structuredClone(workspace);
  edit(candidate,actor);
  for(const m of candidate.maps)if(m.ownerId===actor.id)synchronizeIdeas(candidate,m);
  validateWorkspace(candidate);
  return accountChanges(own(candidate),baseline,revisions);
}
const edit=(view,id,update)=>changes(view,ws=>update(ws.maps.find(m=>m.id===id)));
function newMap(view,{answers,copy,version=PILOT_VERSION}={}){
  let map;
  const batch=changes(view,(ws,actor)=>{
    map=createOwnedMap(ws,{ownerId:actor.id,name:'My worldview',fromMapId:copy});
    map.visibility='private';
    if(answers)saveQuestionnaireDraft(startQuestionnaire(map,version),answers);
  });
  return {id:map.id,batch};
}
async function copyFrom(view,mapId){
  const fingerprint=await mapFingerprint(mapIn(view,mapId));
  return {...newMap(view,{copy:mapId}),copySource:{mapId,fingerprint}};
}
const saveCopy=(g,{batch,copySource},status,backend)=>request(g.person,route(g),status,
  {method:'PUT',body:{...access(g),changes:batch,copySource},backend});
async function denyDatabase(g,batch,status=403){
  const snapshot=await store.communitySnapshot(g.person.id,g);
  await assert.rejects(store.saveCommunityWorkspace(g.person.id,g,snapshot.revision,batch),e=>e.status===status);
}
function score(view,id,x,y){
  const map=mapIn(view,id);
  assert.deepEqual(map.questionnaire,{version,status:'submitted'});
  const answers=questionnaireAnswers(map),result=scoreQuestionnaire(answers);
  assert.deepEqual([result.x,result.y,result.plottable],[x,y,x!==null&&y!==null]);
  return answers;
}

try{
  const beta=await store.snapshot();
  const oak=await create('Oak Street'),river=await create('River Club');
  const sam=await admit(oak,guest),samRiver=await admit(river,guest);
  const member=await admit(oak,third),viewer=await admit(oak,outsider);
  await command(owner,'role',{...scope(oak),...target(member),role:'facilitator'});
  const lead=await current(third,oak.communityId);
  const oldHeaders={'X-Harmonious-Capabilities':oldClient};
  assert.deepEqual((await read(sam)).questionnaireSetting,setting(false,0));
  await manage(member,true,0,404);
  await manage(sam,true,0,403);
  await manage({...lead,communityId:river.communityId},true,0,404);
  await manage(oak,true,0,409,{headers:oldHeaders});
  await manage(oak,true,0,403,{headers:{'X-Harmonious-Participant':guest.id}});
  for(const bad of [{enabled:'yes'},{version:'us-pilot-unknown'},{expectedRevision:-1},{role:'owner'}])
    await manage(oak,true,0,400,{body:{...access(oak),enabled:true,version,expectedRevision:0,...bad}});

  // The same person's answer can differ across groups. Start from an
  // existing empty private map in one and a new draft in the other.
  const oakAnswers={4:{rating:5,note:'Oak draft only'},9:{rating:1},5:{rating:5},6:{rating:1,note:'Oak philosophy'}};
  const riverAnswers={4:{rating:1,note:'River answer'},9:{rating:5},5:{rating:1},6:{rating:5,note:'River philosophy'}};
  const empty=newMap(await read(sam));
  await save(sam,empty.batch);
  const oakId=empty.id;
  const start=edit(await read(sam),oakId,m=>saveQuestionnaireDraft(startQuestionnaire(m),oakAnswers));
  await save(sam,start,409,0);
  await denyDatabase(sam,start);
  const enabled={questionnaireSetting:setting(true,1)};
  assert.deepEqual(await manage(lead,true,0),enabled);
  assert.deepEqual(await manage(lead,true,0),enabled);
  await manage(oak,true,0,409); // Only the original caller can replay the setting.
  await manage(oak,false,0,409);
  assert.deepEqual((await read(samRiver)).questionnaireSetting,setting(false,0));
  const riverDraft=newMap(await read(samRiver),{answers:riverAnswers});
  await save(samRiver,riverDraft.batch,409,0);
  assert.deepEqual(await manage(river,true,0),enabled);
  await save(samRiver,riverDraft.batch,200,1);
  const riverId=riverDraft.id;
  const ownerBefore=await read(oak),leadBefore=await read(lead);
  await save(sam,start,400);
  await save(sam,start,409,0);
  await save(sam,start,409,1,{headers:oldHeaders});
  const unknown=structuredClone(start);
  unknown[0].value.questionnaire.version='other-v1';
  await save(sam,unknown,400,1);
  await denyDatabase(sam,unknown);
  const badAnswer=structuredClone(start);
  badAnswer[0].value.questionnaire.answers[4].rating=7;
  await save(sam,badAnswer,400,1);
  await save(sam,start,200,1);
  assert.equal((await save(sam,start,200,1)).replayed,true);
  // Even an exact replay must fail when the stored definition cannot be trusted.
  for(const extra of [{version:'other-v1'},{scoring:{axes:{}}}]){
    const retry=structuredClone(start);
    Object.assign(retry[0].value.questionnaire,extra);
    const backend={...store,async communitySnapshot(...args){
      const snapshot=await store.communitySnapshot(...args);
      const row=snapshot.records.find(r=>r.kind==='map'&&r.id===oakId);
      Object.assign(row.value.questionnaire,extra);
      assert.deepEqual(row.value,retry[0].value);
      return snapshot;
    }};
    await save(sam,retry,400,1,{backend});
  }
  const draft=await read(sam);
  assert.equal(questionnaireAnswers(mapIn(draft,oakId))[4].rating,5);
  assert.equal(questionnaireAnswers(mapIn(await read(samRiver),riverId))[4].rating,1);
  without(draft,riverId,'River answer','River philosophy');
  assert.deepEqual(await read(oak),ownerBefore);
  assert.deepEqual(await read(lead),leadBefore);
  // A previous client may read unaffected workspaces without inferring
  // whether another member has started a private questionnaire.
  await read(sam,409,{headers:oldHeaders});
  await read(viewer,200,{headers:oldHeaders});
  await share(sam,oakId,'shared',revision(draft,oakId),403);
  const rawDraft=structuredClone(start[0]);
  rawDraft.expectedRevision=revision(draft,oakId);
  rawDraft.value.visibility='shared';
  await denyDatabase(sam,[rawDraft]);

  // Disable between validation and commit. The whole first write must
  // fail, while work already started remains privately resumable.
  const late=newMap(draft,{answers:{1:{note:'Late start'}}});
  let attempts=0;
  const concurrent={...store,async saveCommunityWorkspace(...args){
    if(++attempts===1)await manage(lead,false,1);
    return store.saveCommunityWorkspace(...args);
  }};
  await save(sam,late.batch,409,1,{backend:concurrent});
  assert.equal(attempts,1);
  const paused=await read(sam);
  assert.deepEqual(paused.questionnaireSetting,setting(false,2));
  assert.equal((await save(sam,start,200,1)).replayed,true);
  without(paused,late.id,'Late start');
  assert.deepEqual(mapIn(paused,oakId),mapIn(draft,oakId));
  await save(sam,late.batch,409,2);
  const answers={...oakAnswers,4:{rating:5,note:'Oak answer'}};
  await save(sam,edit(paused,oakId,m=>saveQuestionnaireDraft(m,answers)));
  const resumed=await read(sam);
  const submit=edit(resumed,oakId,m=>submitQuestionnaire(m,questionnaireAnswers(m)));
  const switched=structuredClone(submit);
  switched.find(c=>c.kind==='map').value.questionnaire.version='other-v1';
  await save(sam,switched,400);
  const premature=structuredClone(submit);
  premature.find(c=>c.kind==='map').value.visibility='shared';
  await save(sam,premature,403);
  await denyDatabase(sam,premature);
  const wrongFrame=structuredClone(submit);
  wrongFrame.find(c=>c.kind==='map').value.nodes.find(n=>n.questionnaireItem===4).parent='goal';
  await save(sam,wrongFrame,400);
  const disguised=structuredClone(submit);
  const borrowed=disguised.find(c=>c.kind==='map').value.nodes.find(n=>n.questionnaireItem===4);
  borrowed.reuseMode='adapted';
  borrowed.copiedFrom={mapId:riverId,nodeId:borrowed.id,ideaId:borrowed.ideaId,version:borrowed.ideaVersion};
  await save(sam,disguised,400);
  await save(lead,submit,403);
  await denyDatabase(lead,submit);
  await save(sam,submit);
  assert.equal((await save(sam,submit)).replayed,true);
  const completed=await read(sam);
  assert.equal(mapIn(completed,oakId).visibility,'private');
  const first=score(completed,oakId,-10,10);
  assert.equal(first[6].note,'Oak philosophy');
  for(const reader of [oak,lead,viewer])without(await read(reader),oakId,first[4].nodeId,'Oak answer','Oak philosophy');
  const detached=edit(completed,oakId,m=>changeQuestionnaireAnswer(m,4,4));
  const stripped=detached.find(c=>c.kind==='map');
  delete stripped.value.questionnaire;
  await save(sam,detached,400);
  await denyDatabase(sam,[stripped]);

  const riverSubmit=edit(await read(samRiver),riverId,m=>submitQuestionnaire(m,riverAnswers));
  await save(samRiver,riverSubmit);
  const privateRiver=await read(samRiver);
  const riverFirst=score(privateRiver,riverId,10,-10);
  assert.notEqual(riverFirst[4].nodeId,first[4].nodeId);
  await share(samRiver,riverId,'shared',revision(privateRiver,riverId));
  await share(sam,oakId,'shared',revision(completed,oakId));
  const published=await read(lead);
  assert.equal(score(published,oakId,-10,10)[4].note,'Oak answer');
  without(published,'Oak draft only',riverId,'River answer','River philosophy');
  without(await read(river),oakId,'Oak answer','Oak philosophy');
  await read(lead,409,{headers:oldHeaders});
  await manage(oak,true,2);
  const otherEdit=edit(await read(sam),oakId,m=>changeQuestionnaireAnswer(m,4,1,'Attempt to edit another member'));
  await save(lead,otherEdit,403,3);
  await save(sam,late.batch,409,1); // off then on invalidates the previous start
  await manage(oak,false,3);
  const stillPublished=await read(viewer);
  assert.deepEqual(stillPublished.questionnaireSetting,setting(false,4));
  assert.equal(score(stillPublished,oakId,-10,10)[6].note,'Oak philosophy');
  await command(owner,'role',{...scope(oak),...target(lead),role:'member'});
  await manage(lead,true,4,404);
  const former=await current(third,oak.communityId);
  await manage(former,true,4,403);

  // Completing skipped questions and editing shared answers only changes
  // this map. Another tab cannot silently overwrite the completed work.
  const shared=await read(sam);
  const additions=edit(shared,oakId,m=>addQuestionnaireAnswers(m,{10:{rating:1},14:{note:'Added after sharing'}}));
  const injected=structuredClone(additions);
  injected.find(c=>c.kind==='map').value.questionnaire.items=[];
  await save(sam,injected,400);
  const stale=edit(shared,oakId,m=>changeQuestionnaireAnswer(m,4,1,'An older tab'));
  await save(sam,additions);
  assert.equal((await save(sam,additions)).replayed,true);
  await save(sam,stale,409);
  const editShared=edit(await read(sam),oakId,m=>changeQuestionnaireAnswer(m,4,1,'Current response'));
  await save(sam,editShared);
  const updated=await read(viewer);
  const latest=score(updated,oakId,0,10);
  assert.equal(latest[4].nodeId,first[4].nodeId);
  assert.equal(latest[14].note,'Added after sharing');
  without(updated,'An older tab','Oak answer');
  assert.deepEqual(score(await read(river),riverId,10,-10),riverFirst);

  // An independent copy keeps wording, including the fourth frame,
  // without ratings or a Compass result. Check both private and shared.
  const copy=await copyFrom(updated,oakId);
  await save(viewer,copy.batch,403);
  await saveCopy(viewer,{...copy,copySource:{mapId:oakId,fingerprint:42}},400);
  await saveCopy(viewer,copy);
  const copyPage=await read(viewer),independent=mapIn(copyPage,copy.id);
  assert.equal(independent.visibility,'private');
  assert.equal(independent.questionnaire,undefined);
  assert.deepEqual(questionnaireAnswers(independent),{});
  assert(independent.nodes.some(n=>n.details==='Current response'));
  assert(independent.philosophyNodes.some(n=>n.details==='Added after sharing'));
  for(const n of [...independent.nodes,...independent.philosophyNodes]){
    assert(!Object.hasOwn(n,'questionnaireItem'));
    assert(!Object.hasOwn(n,'questionnaireRating'));
  }
  await share(viewer,copy.id,'shared',revision(copyPage,copy.id));
  const copied=mapIn(await read(oak),copy.id);
  assert(!scoreQuestionnaire(questionnaireAnswers(copied)).plottable);

  // A neutral single answer stays available in the list but has no score.
  await manage(oak,true,4);
  const partial=newMap(await read(former),{answers:{4:{rating:3,note:'Partial response'}}});
  await save(former,partial.batch,200,5);
  await save(former,edit(await read(former),partial.id,m=>submitQuestionnaire(m,questionnaireAnswers(m))));
  await share(former,partial.id,'shared',revision(await read(former),partial.id));
  const partialView=await read(oak);
  assert.equal(score(partialView,partial.id,null,null)[4].note,'Partial response');
  assert.deepEqual(new Set(partialView.workspace.maps.map(m=>m.id)),new Set([oakId,copy.id,partial.id]));
  // Two identical points represent two independent submissions. A third
  // map with copied answer wording contributes no additional point.
  const finish=edit(await read(former),partial.id,m=>addQuestionnaireAnswers(m,{
    9:{rating:3},5:{rating:5},6:{rating:1}
  }));
  await save(former,finish);
  const coincident=await read(oak);
  assert.equal(score(coincident,oakId,0,10)[4].note,'Current response');
  assert.equal(score(coincident,partial.id,0,10)[4].note,'Partial response');
  assert.equal(coincident.workspace.maps.filter(m=>scoreQuestionnaire(questionnaireAnswers(m)).plottable).length,2);

  // Isolate the copy from the observer so its intentionally retained text
  // cannot mask a leaked answer after a block, withdrawal or departure.
  await share(viewer,copy.id,'private',revision(await read(viewer),copy.id));
  const hidden=view=>{
    without(view,oakId,first[4].nodeId,'Current response','Oak philosophy','Added after sharing');
    assert.deepEqual(view.workspace.maps.map(m=>m.id),[partial.id]);
    assert.equal(score(view,partial.id,0,10)[4].note,'Partial response');
  };
  await store.block(owner.id,guest.id,true);
  hidden(await read(oak));
  await store.block(owner.id,guest.id,false);
  const beforeWithdrawal=await read(sam);
  await share(sam,oakId,'private',revision(beforeWithdrawal,oakId));
  hidden(await read(oak));
  assert.equal(mapIn(await read(viewer),copy.id).visibility,'private');
  await share(sam,oakId,'shared',revision(await read(sam),oakId));
  await command(owner,'remove',{...scope(oak),...target(sam)});
  await read(sam,404);
  await save(sam,editShared,404);
  hidden(await read(oak));
  const rejoined=await admit(oak,guest);
  assert.notEqual(rejoined.membershipId,sam.membershipId);
  hidden(await read(rejoined));

  // A Philosophy-only submission has no ordinary nodes carrying copiedFrom
  // references. A pending copy must still honor edits and withdrawal.
  const philosophy=newMap(await read(river),{answers:{6:{rating:5,note:'Freedom of choice'}}});
  await save(river,philosophy.batch,200,1);
  await save(river,edit(await read(river),philosophy.id,m=>submitQuestionnaire(m,questionnaireAnswers(m))));
  await share(river,philosophy.id,'shared',revision(await read(river),philosophy.id));
  const original=await copyFrom(await read(samRiver),philosophy.id);
  assert.equal(original.batch.length,1);
  assert(!original.batch[0].value.nodes.some(n=>n.parent!==null));
  await save(samRiver,original.batch,403);
  const changedNote='We can choose for ourselves';
  await save(river,edit(await read(river),philosophy.id,m=>changeQuestionnaireAnswer(m,6,4,changedNote)));
  await saveCopy(samRiver,original,409);
  const currentView=await read(samRiver),refreshed=await copyFrom(currentView,philosophy.id);
  // A fresh confirmation must match both the selected source and its text.
  await saveCopy(samRiver,{...original,copySource:refreshed.copySource},403);
  const wrongSource=await copyFrom(currentView,riverId);
  await saveCopy(samRiver,{...refreshed,copySource:wrongSource.copySource},403);
  const sameId=structuredClone(refreshed);
  sameId.batch[0].value.philosophyNodes[1].id=mapIn(currentView,philosophy.id).philosophyNodes[1].id;
  await saveCopy(samRiver,sameId,403);
  const before=await read(river);
  let commits=0;
  const withdrawing={...store,async saveCommunityWorkspace(...args){
    if(++commits===1)await share(river,philosophy.id,'private',revision(before,philosophy.id));
    return store.saveCommunityWorkspace(...args);
  }};
  await saveCopy(samRiver,refreshed,403,withdrawing);
  assert.equal(commits,1);
  without(await read(samRiver),original.id,refreshed.id,philosophy.id,changedNote,'Freedom of choice');
  await share(river,philosophy.id,'shared',revision(await read(river),philosophy.id));
  const approved=await copyFrom(await read(samRiver),philosophy.id);
  await saveCopy(samRiver,approved);
  await share(river,philosophy.id,'private',revision(await read(river),philosophy.id));
  assert.equal((await saveCopy(samRiver,approved)).replayed,true);
  const again=await copyFrom(await read(samRiver),approved.id);
  await save(samRiver,again.batch,403);
  await saveCopy(samRiver,again);
  const second=mapIn(await read(samRiver),again.id);
  assert.equal(second.visibility,'private');
  assert.equal(second.questionnaire,undefined);
  assert.equal(second.philosophyNodes[1].details,changedNote);
  assert.notEqual(second.philosophyNodes[1].id,approved.batch[0].value.philosophyNodes[1].id);
  assert.deepEqual(score(await read(samRiver),riverId,10,-10),riverFirst);

  // The selected offering and its revision belong to one community. A
  // switch invalidates new starts while leaving the prior drafts usable.
  const park=await create('Park neighbors'),guestPark=await admit(park,guest);
  const legacy={headers:{'X-Harmonious-Capabilities':pilotOnly}};
  const localSetting=(group,enabled,expectedRevision,status=200,options={})=>request(group.person,
    route(group,'questionnaire'),status,{body:{...access(group),enabled,version:LOCAL_VERSION,expectedRevision},...options});
  await manage(park,true,0,200,legacy);
  const initial=await read(guestPark,200,legacy);
  const originalDraft=newMap(initial,{answers:{4:{rating:4,note:'Pilot only'}}});
  const oldStart=newMap(initial,{answers:{4:{rating:3}}});
  await save(guestPark,originalDraft.batch,200,1,legacy);
  await localSetting(guestPark,true,1,403);
  await localSetting(park,true,1,409,legacy);
  const localSelected={version:LOCAL_VERSION,enabled:true,revision:2};
  assert.deepEqual((await localSetting(park,true,1)).questionnaireSetting,localSelected);
  assert.deepEqual((await localSetting(park,true,1)).questionnaireSetting,localSelected);
  await manage(park,true,1,409);
  await manage(park,true,2,409,legacy);
  await save(guestPark,oldStart.batch,409,1);
  await save(guestPark,oldStart.batch,409,2);
  await denyDatabase(guestPark,oldStart.batch);
  const pilotView=await read(guestPark,200,legacy);
  assert.deepEqual(pilotView.questionnaireSetting,{...localSelected,enabled:false});
  await save(guestPark,edit(pilotView,originalDraft.id,m=>submitQuestionnaire(m,questionnaireAnswers(m))),200,undefined,legacy);
  assert.equal(mapIn(await read(guestPark),originalDraft.id).questionnaire.version,PILOT_VERSION);
  const localInput={version:LOCAL_VERSION,answers:{1:{rating:1,note:'Park meeting time'},4:{rating:5}}};
  const ready=await read(guestPark);
  const local=newMap(ready,localInput),lateLocal=newMap(ready,localInput);
  await save(guestPark,local.batch,409,2,legacy);
  await save(guestPark,local.batch,200,2);
  await read(guestPark,409,legacy);
  without(await read(park,200,legacy),local.id,'Park meeting time');
  const opened=await read(guestPark);
  const relabeled=edit(opened,local.id,m=>saveQuestionnaireDraft(m,{1:{rating:2}}));
  relabeled.find(c=>c.kind==='map').value.questionnaire.version=PILOT_VERSION;
  await save(guestPark,relabeled,400);
  await denyDatabase(guestPark,relabeled);
  await share(guestPark,local.id,'shared',revision(opened,local.id),403);

  // The owner selects a different version after validation but before
  // commit. A retried new start must recheck the setting under its lock.
  let switches=0;
  const switchDuringSave={...store,async saveCommunityWorkspace(...args){
    if(++switches===1)await manage(park,true,2);
    return store.saveCommunityWorkspace(...args);
  }};
  await save(guestPark,lateLocal.batch,409,2,{backend:switchDuringSave});
  assert.equal(switches,1);
  assert((await save(guestPark,local.batch,200,2)).replayed);
  without(await read(guestPark),lateLocal.id);
  without(await read(park,200,legacy),local.id,LOCAL_VERSION);
  const localFinish=edit(opened,local.id,m=>submitQuestionnaire(m,questionnaireAnswers(m)));
  await save(guestPark,localFinish);
  assert((await save(guestPark,localFinish)).replayed);
  const finished=await read(guestPark),finishedMap=mapIn(finished,local.id);
  assert.equal(finishedMap.questionnaire.version,LOCAL_VERSION);
  assert.equal(finishedMap.philosophyNodes[1].questionnaireItem,4);
  await share(guestPark,local.id,'shared',revision(finished,local.id));
  const audience=await read(park);
  const visibleLocal=mapIn(audience,local.id);
  assert.equal(questionnaireAnswers(visibleLocal)[1].note,'Park meeting time');
  assert.equal(scoreQuestionnaire(questionnaireAnswers(visibleLocal),visibleLocal.questionnaire.version).plottable,false);
  await read(park,409,legacy);
  without(await read(river,200,legacy),local.id,'Park meeting time');
  without(await read(samRiver),local.id,'Park meeting time');
  const localCopy=await copyFrom(audience,local.id);
  await saveCopy(park,localCopy);
  const tryPair=status=>request(owner,route(park,'comparisons'),status,{
    headers:{'X-Harmonious-Capabilities':pilotOnly+',community-conversations-v1'},
    body:{...access(park),aMapId:localCopy.id,bMapId:local.id}
  });
  await tryPair(409); // Visible to this member, but the client cannot interpret it.
  await store.block(owner.id,guest.id,true);
  await tryPair(404); // A block must not reveal the other map's version.
  const blocked=await read(park,200,legacy);
  assert(!mapIn(blocked,local.id));
  assert(!mapIn(blocked,localCopy.id).questionnaire);
  assert(mapIn(blocked,localCopy.id).nodes.some(n=>n.details==='Park meeting time'));
  await store.block(owner.id,guest.id,false);
  await share(guestPark,local.id,'private',revision(await read(guestPark),local.id));
  assert(!mapIn(await read(park,200,legacy),local.id));

  // Simulate deploying a retirement before all Workers have updated.
  // A stale Worker still cannot use the selected version for a new start.
  await localSetting(park,true,3);
  await db.exec(`reset role;
    create or replace function public.harmonious_questionnaire_offered(p_version text)
    returns boolean language sql immutable security invoker set search_path=''
    as $$ select coalesce(p_version='us-pilot-v1',false) $$;
    set role service_role;`);
  await denyDatabase(guestPark,lateLocal.batch);
  assert.deepEqual((await read(park)).questionnaireSetting,{version:LOCAL_VERSION,enabled:false,revision:4});
  await localSetting(park,true,4,400);
  await save(guestPark,edit(await read(guestPark),local.id,m=>addQuestionnaireAnswers(m,{2:{rating:4}})));
  const retired=mapIn(await read(guestPark),local.id);
  assert.equal(questionnaireAnswers(retired)[2].rating,4);
  await manage(park,true,4);
  assert.deepEqual((await read(park)).questionnaireSetting,setting(true,5));
  assert.deepEqual((await store.snapshot()).records,beta.records);
  console.log('Community questionnaire passed for version switches, retirement, legacy reads, scoped answers, private submission, edits, copy races, withdrawal and fresh membership.');
}finally{await db.close();}
