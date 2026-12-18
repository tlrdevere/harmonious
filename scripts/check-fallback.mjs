// Run both packaged Workers on the same isolated installation before
// retaining a strict-save fallback. No target URL or credentials.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {convertV4MiniflareOptions,Miniflare} from 'miniflare';
import {cloudflareBundle} from './build-cloudflare.mjs';
import {accountKey,accountChanges,ownedAccountRecords} from '../dist/account-model.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {LOCAL_VERSION,QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,questionnaireAnswers,addQuestionnaireAnswers} from '../dist/questionnaire-model.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {saveAccountChanges} from '../worker/account-api.mjs';
import {alice,bob,organizer,outsider,caps} from '../tests/facilitation-fixture.mjs';
import {scaleFixture} from '../tests/scale-fixture.mjs';
import {seedRecovery} from '../tests/recovery-fixture.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const output='build/fallback';
const capabilities=caps+',map-deletion-v1,philosophy-v1,questionnaire-v1,large-library-v1,large-roster-v1,scoped-records-v1';
const newcomer={id:'66666666-6666-4666-8666-666666666666',name:'New reader'};

// The service boundary is fully local. Emulate Auth and map only the expected
// REST calls to the actual migrated database, running as service_role.
function bridge({db,store,users,env},stats,strict){
  const actors=[alice,bob,organizer,outsider,newcomer];
  return async request=>{
    const url=new URL(request.url);
    assert.equal(url.origin,env.SUPABASE_URL);
    if(url.pathname==='/auth/v1/user'){
      const actor=actors.find(a=>request.headers.get('authorization')==='Bearer '+a.id);
      assert(actor);
      return Response.json({id:actor.id,email:'reader@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z',
        user_metadata:{display_name:actor.name},...users.find(u=>u.id===actor.id)});
    }
    if(url.pathname==='/auth/v1/admin/users/'+alice.id)return Response.json(users.find(u=>u.id===alice.id));
    assert.equal(request.headers.get('apikey'),env.SUPABASE_SECRET_KEY);
    const p=await request.json();
    try{
      switch(url.pathname){
        case '/rest/v1/rpc/harmonious_account_snapshot':{
          const result=await db.query('select public.harmonious_account_snapshot($1,$2,$3,$4) as data',
            [p.p_actor,JSON.stringify(p.p_changes),p.p_after&&JSON.stringify(p.p_after),p.p_limit]);
          const page=result.rows[0].data;
          if(p.p_after)stats.continuations++;
          assert(!page.records.some(r=>r.kind==='map'&&r.value.name.startsWith('Private example ')));
          return Response.json(page);
        }
        case '/rest/v1/rpc/harmonious_commit':
          stats.strictCommits++;
          return Response.json(await store.commit(p.p_actor,p.p_generation,p.p_changes));
        case '/rest/v1/rpc/harmonious_commit_independent':
          assert(!strict,'Fallback attempted an independent save');
          stats.independentCommits++;
          return Response.json(await store.commit(p.p_actor,p.p_generation,p.p_changes,true));
        case '/rest/v1/rpc/harmonious_block':
          return Response.json(await store.block(p.p_actor,p.p_target,p.p_blocked));
        case '/rest/v1/rpc/harmonious_activity_snapshot':
          return Response.json(await store.activitySnapshot(p.p_actor,p.p_open));
        case '/rest/v1/rpc/harmonious_facilitation_snapshot':
          return Response.json(await store.facilitationSnapshot(p.p_actor,p.p_manager,p.p_command,p.p_input));
        default:assert.fail('Unexpected rehearsal request');
      }
    }catch(error){
      if(![400,403,409].includes(error.status))throw error;
      return Response.json({message:error.message},{status:error.status});
    }
  };
}

function client(mf,origin){
  return async(actor,{path='workspace',changes,input,headers={},status=200}={})=>{
    const response=await mf.dispatchFetch(origin+'/api/'+path,{
      method:changes?'PUT':input?'POST':'GET',body:JSON.stringify(changes?{changes}:input),
      headers:{origin,cookie:'__Host-harmonious-access='+actor.id,'content-type':'application/json',
        'X-Harmonious-Capabilities':capabilities+','+QUESTIONNAIRE_CATALOG_CAPABILITY+',inquiry-checks-v1',...headers}});
    const result=await response.json();
    assert.equal(response.status,status,path+' '+(result.error||''));
    return result;
  };
}

// Derive changes from the reader's projected records just as an open tab would.
function stage({workspace,ownedKeys,revisions,actor},mutate){
  const records=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const before=new Map(records().map(r=>[accountKey(r.kind,r.id),r.value]));
  mutate(workspace);
  for(const m of workspace.maps)if(m.ownerId===actor.id)synchronizeIdeas(workspace,m);
  return accountChanges(records(),before,revisions);
}

async function rehearse(primary,fallback,expected){
  const find=(view,id)=>view.workspace.maps.find(m=>m.id===id);
  const change=(view,id,fields)=>({kind:'map',id,expectedRevision:view.revisions[accountKey('map',id)],
    value:{...find(view,id),...fields}});
  const {surveyId,deletedId,placementId,source,eventId,comparisonId}=expected;
  const initial=await fallback(newcomer);
  assert.equal(initial.workspace.participants.length,1001);
  const mine=initial.workspace.maps.filter(m=>m.ownerId===newcomer.id);
  assert.equal(mine.length,1);
  const id=mine[0].id;
  assert.equal(mine[0].visibility,'private');
  assert.deepEqual(initial.workspace.maps.filter(m=>m.visibility==='private'),mine);
  const older=await fallback(newcomer,{headers:{'X-Harmonious-Capabilities':caps},status:409});
  assert.equal(older.code,'CLIENT_UPDATE_REQUIRED');
  assert.equal(older.requiredCapability,'large-roster-v1');

  const edits=[change(initial,id,{name:'Saved after rollback'})];
  await fallback(newcomer,{changes:edits});
  assert((await primary(newcomer,{changes:edits})).replayed);
  await primary(newcomer,{changes:[change(initial,id,{name:'Stale edit'})],status:409});
  const current=await primary(newcomer);
  assert.equal(find(current,id).name,'Saved after rollback');
  assert.equal(current.revisions[accountKey('map',id)],2);
  const later=[change(current,id,{name:'Saved after return'})];
  await primary(newcomer,{changes:later});
  assert((await fallback(newcomer,{changes:later})).replayed);
  await fallback(newcomer,{changes:edits,status:409});
  assert.equal(find(await fallback(newcomer),id).name,'Saved after return');
  const large=await fallback(outsider);
  assert(!find(large,id));
  assert.equal(large.workspace.maps.filter(m=>m.ownerId===outsider.id).length,101);
  const legacy=await fallback(outsider,{headers:{'X-Harmonious-Capabilities':caps},status:409});
  assert.equal(legacy.requiredCapability,'large-library-v1');

  const owner=await primary(alice);
  assert(!find(owner,deletedId)&&!find(owner,placementId));
  const peer=await fallback(bob);
  assert(find(peer,source.mapId)&&find(peer,placementId)&&!find(peer,surveyId));
  assert.equal(find(owner,surveyId).visibility,'private');
  await fallback(alice,{changes:[change(owner,surveyId,{visibility:'shared'})]});
  assert(find(await primary(bob),surveyId));
  const shared=await primary(alice);
  await primary(alice,{changes:[change(shared,surveyId,{visibility:'private'})]});
  assert(!find(await fallback(bob),surveyId));

  const inbox=await fallback(alice,{path:'activity'});
  assert(inbox.items.some(item=>item.id===eventId&&item.suppressed));
  assert.deepEqual(inbox.mutedComparisons,[comparisonId]);
  assert.equal((await primary(outsider,{path:'activity'})).items.length,0);
  const headers={'X-Harmonious-Participant':alice.id,'X-Harmonious-Grant-Version':'1'};
  const delegated=await fallback(organizer,{headers});
  assert.equal(delegated.actor.id,alice.id);
  assert(!find(delegated,surveyId));
  const pair={aMapId:source.mapId,bMapId:peer.workspace.maps.find(m=>m.ownerId===bob.id&&m.visibility==='shared').id};
  const message=(view,body)=>stage(view,ws=>ws.discussions.push(makeDiscussion(ws,{
    kind:'interaction',action:'request_explanation',target:source,comparisonId,body,
    interaction:{mode:'inquiry',options:[]}},bob.id)));
  const sent=message(peer,'A private request');
  await primary(bob,{changes:sent});
  assert((await fallback(bob,{changes:sent})).replayed);
  const stale=message(await fallback(bob),'Waiting in another tab');
  assert((await primary(alice)).workspace.discussions.some(d=>d.body==='A private request'));
  const block=(request,actor,target,blocked=true)=>request(actor,{
    path:'safety/block',input:{actorId:actor.id,targetId:target.id,blocked}});
  await block(primary,alice,bob);

  // A rollback must enforce a block made on the primary, and vice versa.
  // A saved bookmark, previously accepted batch and stale draft all become
  // unavailable, even while an unrelated reader can still see both shares.
  async function protectedPair(request){
    for(const [actor,other] of [[alice,bob],[bob,alice]]){
      const {workspace}=await request(actor);
      assert(!workspace.maps.some(m=>m.ownerId===other.id));
      assert(!workspace.participants.some(p=>p.id===other.id));
      assert(!workspace.comparisonThreads.some(t=>t.id===comparisonId));
      assert(!workspace.discussions.some(d=>d.comparisonId===comparisonId));
      assert(!JSON.stringify(workspace).includes('A private request'));
      await request(actor,{path:'comparisons',input:pair,status:403});
    }
    for(const changes of [sent,stale])await request(bob,{changes,status:403});
    const activity=await request(alice,{path:'activity'});
    assert.deepEqual(activity.items,[]);
    assert.deepEqual(activity.mutedComparisons,[]);
    await request(alice,{path:'activity/open',input:{id:eventId},status:404});
    const other=await request(outsider);
    assert(find(other,pair.aMapId)&&find(other,pair.bMapId));
    assert(!find(other,placementId)&&!find(other,surveyId));
    assert(!JSON.stringify(other).includes(comparisonId));
  }
  await protectedPair(fallback);
  // Keep the operator's unrelated active grant, then revoke it by blocking
  // on the fallback. The distinct read-only admin view still works.
  assert.equal((await fallback(organizer,{headers})).actor.id,alice.id);
  await block(fallback,alice,organizer);
  for(const request of [primary,fallback]){
    await request(organizer,{headers,status:403});
    assert(!find(await request(organizer),source.mapId));
    const {safety}=await request(organizer,{path:'session'});
    assert(safety.inspector&&!safety.reporting&&!safety.reviewer);
    const inspect=(actor,mapId,status=200)=>request(actor,{path:'safety/inspect',input:{actorId:actor.id,mapId},status});
    const result=await inspect(organizer,source.mapId);
    assert.equal(result.id,source.mapId);
    assert(!JSON.stringify(result).includes('A private request'));
    await inspect(organizer,surveyId,404);
    await inspect(bob,source.mapId,403);
    await request(organizer,{path:'safety/queue',input:{actorId:organizer.id},status:403});
  }

  // The private placement remains editable. Persist a distinct edit with
  // each build and reload through the other while the block is still active.
  const copiedTitle=find(peer,source.mapId).nodes.find(n=>n.id===source.nodeId).title;
  const localTitle='My independent wording';
  const copyEdit=stage(await fallback(bob),ws=>{
    const copy=ws.maps.find(m=>m.id===placementId).nodes.find(n=>n.title===copiedTitle);
    copy.title=localTitle;
  });
  await fallback(bob,{changes:copyEdit});
  const updated=await primary(bob);
  assert(find(updated,placementId).nodes.some(n=>n.title===localTitle));
  await primary(bob,{changes:[change(updated,placementId,{name:'My private edit'})]});
  assert.equal(find(await fallback(bob),placementId).name,'My private edit');
  assert(find(await primary(alice),source.mapId).nodes.some(n=>n.title===copiedTitle));
  // The peer's own block must survive withdrawal of the first block.
  await block(fallback,bob,alice);
  await block(primary,alice,bob,false);
  await protectedPair(primary);
  await block(primary,alice,organizer,false);
  await fallback(organizer,{headers,status:403});
  await block(fallback,bob,alice,false);
  const restored=await primary(alice);
  assert(restored.workspace.discussions.some(d=>d.body==='A private request'));
  assert(!restored.workspace.discussions.some(d=>d.body==='Waiting in another tab'));
  assert.equal((await primary(alice,{path:'activity'})).unreadCount,0);

  // A previous reader may keep working while all newer maps are private
  // to someone else. After sharing, neither build may return data it cannot read.
  const mineById=ws=>ws.maps.find(map=>map.id===id);
  const answers={1:{rating:2,note:'Fictional town hall'},4:{rating:5}};
  const draft=stage(await primary(newcomer),ws=>saveQuestionnaireDraft(startQuestionnaire(mineById(ws),LOCAL_VERSION),answers));
  const refresh=async(request,actor,options={})=>{
    const reply=await request(actor,{...options,headers:{'X-Harmonious-Capabilities':capabilities},status:409});
    assert.equal(reply.code,'CLIENT_UPDATE_REQUIRED');
    assert.equal(reply.requiredCapability,QUESTIONNAIRE_CATALOG_CAPABILITY);
    assert(!JSON.stringify(reply).includes('Fictional town hall'));
  };
  await refresh(primary,newcomer,{changes:draft});
  await primary(newcomer,{changes:draft});
  assert((await fallback(newcomer,{changes:draft})).replayed);
  await refresh(fallback,newcomer);
  const legacyReader={headers:{'X-Harmonious-Capabilities':capabilities}};
  assert(!find(await fallback(bob,legacyReader),id));
  const openEvent={path:'activity/open',input:{id:eventId}};
  assert(!find((await primary(alice,{...openEvent,...legacyReader})).workspaceEnvelope,id));
  const resume=await fallback(newcomer);
  assert.equal(find(resume,id).questionnaire.answers[1].note,answers[1].note);
  const submit=stage(resume,ws=>submitQuestionnaire(mineById(ws),answers));
  await fallback(newcomer,{changes:submit});
  assert((await primary(newcomer,{changes:submit})).replayed);
  const saved=await primary(newcomer),prior=questionnaireAnswers(find(saved,id));
  const more=stage(saved,ws=>addQuestionnaireAnswers(mineById(ws),{3:{rating:1}}));
  await primary(newcomer,{changes:more});
  const revised=await fallback(newcomer);
  assert.equal(questionnaireAnswers(find(revised,id))[1].nodeId,prior[1].nodeId);
  await fallback(newcomer,{changes:[change(revised,id,{visibility:'shared'})]});
  for(const request of [primary,fallback]){
    await refresh(request,bob);
    await refresh(request,alice,openEvent);
    assert.equal(find((await request(alice,openEvent)).workspaceEnvelope,id).questionnaire.version,LOCAL_VERSION);
    const visible=find(await request(bob),id);
    assert.equal(visible.questionnaire.version,LOCAL_VERSION);
    assert.equal(questionnaireAnswers(visible)[3].rating,1);
  }
  await primary(newcomer,{changes:[change(await primary(newcomer),id,{visibility:'private'})]});
  assert(!find(await fallback(bob,legacyReader),id));
  assert(!find((await fallback(alice,{...openEvent,...legacyReader})).workspaceEnvelope,id));

  // Both packages must keep the same node, participants and exact feedback.
  // A previous reader cannot store or retrieve an unfamiliar interaction,
  // even via an alert, but can still work outside the pair.
  const priorHeaders={'X-Harmonious-Capabilities':capabilities+','+QUESTIONNAIRE_CATALOG_CAPABILITY};
  const requireRefresh=async(request,actor,options={})=>{
    const result=await request(actor,{...options,headers:priorHeaders,status:409});
    assert.equal(result.code,'CLIENT_UPDATE_REQUIRED');
    assert.equal(result.requiredCapability,'inquiry-checks-v1');
    assert(!JSON.stringify(result).includes('Fictional restatement'));
  };
  const check=stage(await primary(bob),ws=>ws.discussions.push(makeDiscussion(ws,{
    kind:'interaction',action:'request_explanation',target:source,comparisonId,body:'Fictional restatement',
    interaction:{mode:'inquiry',options:['understanding']}},bob.id)));
  await requireRefresh(primary,bob,{changes:check});
  await primary(bob,{changes:check});
  assert((await fallback(bob,{changes:check})).replayed);
  const question=check.find(c=>c.kind==='discussion').value;
  const feedback=stage(await fallback(alice),ws=>ws.discussions.push(makeDiscussion(ws,{
    kind:'interaction',action:'respond',target:{type:'entry',entryId:question.id},comparisonId,body:'One small correction',
    interaction:{mode:'inquiry',options:['partly_accurate']}},alice.id)));
  await fallback(alice,{changes:feedback});
  for(const request of [primary,fallback]){
    await requireRefresh(request,bob);
    await requireRefresh(request,alice,openEvent);
    const result=await request(bob);
    const response=result.workspace.discussions.find(r=>r.target.entryId===question.id);
    assert.equal(response.interaction.options[0],'partly_accurate');
    assert.equal(response.sourceSnapshots[0].wording.body,question.body);
    assert(!(await request(newcomer,{headers:priorHeaders})).workspace.discussions.some(r=>r.id===question.id));
  }
}

export async function checkFallback(){
  const primary=await cloudflareBundle(),fallback=await cloudflareBundle({strictSaves:true});
  const independent='harmonious_commit_independent';
  assert(primary.includes(independent)&&!fallback.includes(independent));
  assert(primary.replace(independent,'harmonious_commit')===fallback,
    'Unexpected difference between the two packaged Workers');
  const config=JSON.parse(await readFile('wrangler.jsonc','utf8'));
  const fixture=await scaleFixture(1000,1000);
  const {db,store,env}=fixture;
  const stats={strictCommits:0,independentCommits:0,continuations:0},workers=[];
  function launch(script,strict){
    const mf=new Miniflare(convertV4MiniflareOptions({script,modules:true,cf:false,host:'127.0.0.1',
      compatibilityDate:config.compatibility_date,name:strict?'fallback':'primary',
      bindings:{...env,MODERATION_ADMIN_ID:organizer.id},outboundService:bridge(fixture,stats,strict)}));
    workers.push(mf);
    return client(mf,env.APP_ORIGIN);
  }
  try{
    const expected=await seedRecovery(store,{alice,bob,organizer,outsider});
    await saveAccountChanges(store,outsider.id,Array.from({length:100},()=>initialAccountChanges(outsider)[1]));
    await db.exec('reset role');
    await db.query('insert into auth.users(id) values ($1)',[newcomer.id]);
    await db.exec('set role service_role');
    await rehearse(launch(primary,false),launch(fallback,true),expected);
    assert(stats.strictCommits>0&&stats.independentCommits>0&&stats.continuations>0);
    const {rows:[counts]}=await db.query(`select count(*) filter(where kind='profile')::int as participants,
      count(*) filter(where kind='map' and content->>'deletedAt' is null)::int as maps
      from public.harmonious_records`);
    assert(counts.participants>500&&counts.maps>100);
    Object.assign(stats,counts);
  }finally{
    try{await Promise.all(workers.map(mf=>mf.dispose()));}finally{await db.close();}
  }

  // Only the tested bytes are eligible. An older digest in this directory
  // must never be chosen by a wildcard or filesystem modification time.
  const sha256=digest(fallback),path=output+'/worker-'+sha256+'.mjs';
  await mkdir(output,{recursive:true});
  try{await writeFile(path,fallback,{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
  assert.equal(digest(await readFile(path)),sha256);
  const result={sha256,path,primarySha256:digest(primary),...stats};
  await writeFile(output+'/verified.json',JSON.stringify(result)+'\n');
  return result;
}

if(import.meta.main)console.log(JSON.stringify(await checkFallback()));
