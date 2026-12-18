// Phase 5D and 6G concurrency rehearsal. Disposable local PostgreSQL only.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {LOCAL_VERSION} from '../dist/questionnaire-catalog.mjs';
import {PILOT_VERSION,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,
  questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';

const oak=randomUUID(),river=randomUUID();
const scope=(community,actor=randomUUID())=>({community,actor,id:randomUUID(),permission:1});
const owner=scope(oak),facilitator=scope(oak),member=scope(oak);
const otherOwner=scope(river,owner.actor),otherMember=scope(river,member.actor);
const args=s=>`'${s.actor}','${s.community}','${s.id}',${s.permission}`;
const json=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
const expected=(enabled,revision,version=PILOT_VERSION)=>({enabled,revision,version});
const toggle=(s,enabled,revision,version=PILOT_VERSION)=>`${args(s)},'${version}',${enabled},${revision}`;
const settingCall=(...input)=>`set role service_role; select public.test_setting(${toggle(...input)});`;
const row=(value,expectedRevision=0,kind='map')=>({kind,id:value.id,value,expectedRevision});
const batch=(s,view,...changes)=>`${args(s)},${view.revision},${json(changes)}`;
const saveCall=(...input)=>`set role service_role; select public.test_save(${batch(...input)});`;
const hold=expression=>`set local role service_role; do $$begin perform ${expression}; end $$`;
function start(s,rating,version=PILOT_VERSION){
  const ws={participants:[{id:s.id,name:'Reader'}],maps:[],ideas:[]};
  const map=startQuestionnaire(createOwnedMap(ws,{name:'My worldview',ownerId:s.id}),version);
  saveQuestionnaireDraft(map,{4:{rating,note:'A private draft'}});
  return {ws,map};
}
const result=await withRecoverySandbox(async({source:db})=>{
  const {version,race,schema}=await prepareCommunitySandbox(db);
  assert(schema.some(m=>m.name==='community_questionnaire'));
  await db.sql(`insert into auth.users(id) values ('${owner.actor}'),('${facilitator.actor}'),('${member.actor}');
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Reader') from auth.users;
    insert into public.harmonious_communities(id,name) values ('${oak}','Oak'),('${river}','River');
    insert into public.harmonious_community_memberships(community_id,id,account_id,role) values
      ${[owner,facilitator,member,otherOwner,otherMember].map(s=>
        `('${s.community}','${s.id}','${s.actor}','${s===facilitator?'facilitator':[owner,otherOwner].includes(s)?'owner':'member'}')`).join(',')};
    create function public.test_setting(uuid,uuid,uuid,bigint,text,boolean,bigint) returns text
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_questionnaire($1,$2,$3,$4,$5,$6,$7)::text;
      exception when sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
      end $$;
    create function public.test_save(uuid,uuid,uuid,bigint,bigint,jsonb) returns text
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_save($1,$2,$3,$4,$5,$6)::text;
      exception when sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
      end $$;`);
  const view=async s=>JSON.parse(await db.sql(`set role service_role; select public.harmonious_community_workspace(${args(s)});`));
  const apply=async(s,...changes)=>JSON.parse(await db.sql(saveCall(s,await view(s),...changes)));
  const maps=page=>page.records.filter(r=>r.kind==='map').map(r=>r.value);
  const {ws,map}=start(member,1);
  const before=await view(otherMember),empty=await view(member);
  assert.deepEqual(empty.questionnaireSetting,expected(false,0));
  assert.equal(await db.sql(saveCall(member,empty,row(map))),'PT403');
  assert.equal(await db.sql(settingCall(member,true,0)),'PT403');

  // Two organizers click at the same time. Each exact retry remains bound
  // to the original actor. Nothing changed in the other community.
  const organizers=[owner,facilitator],actions=organizers.map(s=>settingCall(s,true,0));
  const replies=await race('enable_questionnaire',
    `do $$begin perform 1 from public.harmonious_communities where id='${oak}' for update;end $$`,actions);
  assert.equal(replies.filter(r=>r==='PT409').length,1);
  const winner=replies.findIndex(r=>r!=='PT409');
  assert.deepEqual(JSON.parse(replies[winner]),expected(true,1));
  assert.equal(await db.sql(actions[winner]),replies[winner]);
  assert.equal(await db.sql(actions[1-winner]),'PT409');
  assert.deepEqual(await view(otherMember),before);
  assert.equal(await db.sql(saveCall(otherMember,before,row(start(otherMember,5).map))),'PT403');

  // An accepted start preceding a pause survives. An in-flight start
  // following a pause conflicts and a fresh attempt still cannot start.
  const on=await view(member);
  const [paused]=await race('draft_first',hold(`public.harmonious_community_save(${batch(member,on,row(map))})`),
    [settingCall(facilitator,false,1)]);
  assert.deepEqual(JSON.parse(paused),expected(false,2));
  assert.deepEqual(maps(await view(member)),[map]);
  assert.deepEqual(maps(await view(facilitator)),[]);
  assert.deepEqual(JSON.parse(await db.sql(settingCall(owner,true,2))),expected(true,3));
  const stale=await view(member),late=start(member,5).map;
  assert.deepEqual(await race('pause_first',hold(`public.harmonious_community_questionnaire(${toggle(owner,false,3)})`),
    [saveCall(member,stale,row(late))]),['PT409']);
  assert.equal(await db.sql(saveCall(member,await view(member),row(late))),'PT403');
  assert.deepEqual(maps(await view(member)),[map]);

  // Completing an existing draft remains private until a separate save.
  // Keep both a scored map and a different answer by the same account in River.
  submitQuestionnaire(map,{4:{rating:1},5:{rating:4},6:{rating:3},9:{rating:1}});
  synchronizeIdeas(ws,map);
  await apply(member,row(map,1),...ws.ideas.map(i=>row(i,0,'idea')));
  assert.deepEqual(maps(await view(facilitator)),[]);
  await apply(member,row({...map,visibility:'shared'},2));
  const visible=await view(facilitator);
  assert.equal(scoreQuestionnaire(questionnaireAnswers(maps(visible)[0])).plottable,true);
  assert.deepEqual(JSON.parse(await db.sql(settingCall(otherOwner,true,0))),expected(true,1));
  await apply(otherMember,row(start(otherMember,5).map));
  assert.equal(questionnaireAnswers(maps(await view(otherMember))[0])[4].rating,5);
  assert.equal(questionnaireAnswers(maps(await view(member))[0])[4].rating,1);
  assert.deepEqual(await view(facilitator),visible);

  // The old facilitation form is already waiting on the community lock
  // when the owner commits a demotion. Reopening as a member cannot retry it.
  const demote={communityId:oak,membershipId:owner.id,permissionRevision:1,
    targetId:facilitator.id,targetRevision:1,role:'member'};
  const roleChange=`public.harmonious_community_membership('${owner.actor}','role',${json(demote)})`;
  assert.deepEqual(await race('questionnaire_demotion',hold(roleChange),[settingCall(facilitator,true,4)]),['PT404']);
  assert.equal(await db.sql(settingCall({...facilitator,permission:2},true,4)),'PT403');
  assert.deepEqual((await view(member)).questionnaireSetting,expected(false,4));
  assert.deepEqual((await view(otherMember)).questionnaireSetting,expected(true,1));
  await apply(member,row(map,3));
  assert.deepEqual(maps(await view(owner)),[]);

  // A pilot form already in flight must not become a Local response. The
  // same person in River can keep working on the independently enabled pilot.
  assert.deepEqual(JSON.parse(await db.sql(settingCall(owner,true,4))),expected(true,5));
  const pilotOpen=await view(member),newPilot=start(member,4);
  const switchLocal=`public.harmonious_community_questionnaire(${toggle(owner,true,5,LOCAL_VERSION)})`;
  assert.deepEqual(await race('switch_first',hold(switchLocal),[saveCall(member,pilotOpen,row(newPilot.map))]),['PT409']);
  const localOpen=await view(member);
  assert.deepEqual(localOpen.questionnaireSetting,expected(true,6,LOCAL_VERSION));
  assert.equal(await db.sql(saveCall(member,localOpen,row(newPilot.map))),'PT403');
  const local=start(member,3,LOCAL_VERSION);
  const [switched]=await race('local_first',hold(`public.harmonious_community_save(${batch(member,localOpen,row(local.map))})`),
    [settingCall(owner,true,6)]);
  assert.deepEqual(JSON.parse(switched),expected(true,7));
  assert.equal(await db.sql(saveCall(member,await view(member),row(start(member,3,LOCAL_VERSION).map))),'PT403');
  submitQuestionnaire(local.map,questionnaireAnswers(local.map));
  synchronizeIdeas(local.ws,local.map);
  await apply(member,row(local.map,1),...local.ws.ideas.map(i=>row(i,0,'idea')));
  assert.deepEqual(maps(await view(owner)),[]);
  await apply(member,row({...local.map,visibility:'shared'},2));
  const [visibleLocal]=maps(await view(owner));
  assert.equal(visibleLocal.questionnaire.version,LOCAL_VERSION);
  assert.equal(questionnaireAnswers(visibleLocal)[4].rating,3);
  assert(!scoreQuestionnaire(questionnaireAnswers(visibleLocal),LOCAL_VERSION).plottable);
  assert.equal(questionnaireAnswers(maps(await view(otherMember))[0])[4].rating,5);
  assert.deepEqual((await view(otherMember)).questionnaireSetting,expected(true,1));
  await apply(member,row(local.map,3));
  assert.deepEqual(maps(await view(owner)),[]);
  assert.equal(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'),'0');
  return {version,concurrentEnables:2,winningUpdates:1,exactRetries:1,acceptedBeforePause:1,
    rejectedAfterPause:1,rejectedAfterDemotion:1,versionSwitchRaces:2,completedAfterSwitch:1,isolatedSpaces:2,deadlocks:0};
});
console.log(JSON.stringify(result));
