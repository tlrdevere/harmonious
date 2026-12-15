// Build the reviewed pre-independent-save Worker in a separate directory.
// Only the locally pinned history is accepted. No target URL or credentials.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {convertV4MiniflareOptions,Miniflare} from 'miniflare';
import {accountKey} from '../dist/account-model.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {alice,bob,organizer,outsider,caps} from '../tests/facilitation-fixture.mjs';
import {scaleFixture} from '../tests/scale-fixture.mjs';
import {seedRecovery} from '../tests/recovery-fixture.mjs';

const revision='97e4ebda80df4d3bccb48e65078d49b52ac5db20';
const sha256='f88d3d2eebdf10b081591e950881a253b3088154ab459820e67ed4a6aa4aba79';
const digest=value=>createHash('sha256').update(value).digest('hex');
const output='build/fallback';
const capabilities=caps+',map-deletion-v1,philosophy-v1,questionnaire-v1,large-library-v1,large-roster-v1,scoped-records-v1';
const newcomer={id:'66666666-6666-4666-8666-666666666666',name:'New reader'};

async function build(){
  await mkdir(output,{recursive:true});
  const cwd=await mkdtemp(join(output,'stage-'));
  try{
    const source=execFileSync('git',['archive','--format=tar',revision,'--','dist','worker','package.json',
      'wrangler.jsonc','scripts/build-cloudflare.mjs','scripts/client-assets.mjs'],{maxBuffer:16*1024*1024});
    execFileSync('tar',['-xf','-'],{cwd,input:source});
    execFileSync(process.execPath,['scripts/build-cloudflare.mjs'],{cwd});
    const config=JSON.parse(await readFile(join(cwd,'wrangler.jsonc'),'utf8'));
    const script=await readFile(join(cwd,config.main),'utf8');
    assert.equal(digest(script),sha256,'Unexpected fallback build. Review the source and pinned toolchain.');
    return {script,compatibilityDate:config.compatibility_date};
  }finally{await rm(cwd,{recursive:true,force:true});}
}

// The service boundary is fully local. Emulate Auth and map only the expected
// REST calls to the actual migrated database, running as service_role.
function bridge({db,store,users,env},stats){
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
        case '/rest/v1/rpc/harmonious_activity_snapshot':
          return Response.json(await store.activitySnapshot(p.p_actor,p.p_open));
        case '/rest/v1/rpc/harmonious_facilitation_snapshot':
          return Response.json(await store.facilitationSnapshot(p.p_actor,p.p_manager,p.p_command,p.p_input));
        default:assert.fail('Unexpected fallback request');
      }
    }catch(error){
      if(![400,403,409].includes(error.status))throw error;
      return Response.json({message:error.message},{status:error.status});
    }
  };
}

async function rehearse(mf,fixture,expected){
  const origin=fixture.env.APP_ORIGIN;
  const request=async(actor,{path='workspace',changes,headers={},status=200}={})=>{
    const response=await mf.dispatchFetch(origin+'/api/'+path,{
      method:changes?'PUT':'GET',body:changes?JSON.stringify({changes}):undefined,
      headers:{origin,cookie:'__Host-harmonious-access='+actor.id,'content-type':'application/json',
        'X-Harmonious-Capabilities':capabilities,...headers}});
    const result=await response.json();
    assert.equal(response.status,status,path+' '+(result.error||''));
    return result;
  };
  const find=(view,id)=>view.workspace.maps.find(m=>m.id===id);
  const change=(view,id,fields)=>({kind:'map',id,expectedRevision:view.revisions[accountKey('map',id)],
    value:{...find(view,id),...fields}});
  const {surveyId,deletedId,placementId,source,eventId,comparisonId}=expected;
  const initial=await request(newcomer);
  assert.equal(initial.workspace.participants.length,1001);
  const mine=initial.workspace.maps.filter(m=>m.ownerId===newcomer.id);
  assert.equal(mine.length,1);
  const id=mine[0].id;
  assert.equal(mine[0].visibility,'private');
  assert.deepEqual(initial.workspace.maps.filter(m=>m.visibility==='private'),mine);
  const older=await request(newcomer,{headers:{'X-Harmonious-Capabilities':caps},status:409});
  assert.equal(older.code,'CLIENT_UPDATE_REQUIRED');
  assert.equal(older.requiredCapability,'large-roster-v1');

  const edits=[change(initial,id,{name:'Saved after rollback'})];
  await request(newcomer,{changes:edits});
  assert((await request(newcomer,{changes:edits})).replayed);
  await request(newcomer,{changes:[change(initial,id,{name:'Stale edit'})],status:409});
  assert.equal(find(await request(newcomer),id).name,'Saved after rollback');
  const large=await request(outsider);
  assert(!find(large,id));
  assert.equal(large.workspace.maps.filter(m=>m.ownerId===outsider.id).length,101);
  const legacy=await request(outsider,{headers:{'X-Harmonious-Capabilities':caps},status:409});
  assert.equal(legacy.requiredCapability,'large-library-v1');

  const owner=await request(alice);
  assert(!find(owner,deletedId)&&!find(owner,placementId));
  const peer=await request(bob);
  assert(find(peer,source.mapId)&&find(peer,placementId)&&!find(peer,surveyId));
  assert.equal(find(owner,surveyId).visibility,'private');
  await request(alice,{changes:[change(owner,surveyId,{visibility:'shared'})]});
  assert(find(await request(bob),surveyId));
  const shared=await request(alice);
  await request(alice,{changes:[change(shared,surveyId,{visibility:'private'})]});
  assert(!find(await request(bob),surveyId));

  const inbox=await request(alice,{path:'activity'});
  assert(inbox.items.some(item=>item.id===eventId&&item.suppressed));
  assert.deepEqual(inbox.mutedComparisons,[comparisonId]);
  assert.equal((await request(outsider,{path:'activity'})).items.length,0);
  const headers={'X-Harmonious-Participant':alice.id,'X-Harmonious-Grant-Version':'1'};
  const delegated=await request(organizer,{headers});
  assert.equal(delegated.actor.id,alice.id);
  assert(!find(delegated,surveyId));
  await fixture.command(alice,'revoke',{participantId:alice.id,expectedVersion:1});
  await request(organizer,{headers,status:403});

  // The current reader must still see the fallback's committed edit.
  const current=await accountWorkspace(fixture.store,newcomer);
  assert.equal(find(current,id).name,'Saved after rollback');
  assert.equal(current.revisions[accountKey('map',id)],2);
}

const bundle=await build();
const fixture=await scaleFixture(1000,1000);
const stats={strictCommits:0,continuations:0};
try{
  const {db,store,env}=fixture;
  const expected=await seedRecovery(store,{alice,bob,organizer,outsider});
  await saveAccountChanges(store,outsider.id,Array.from({length:100},()=>initialAccountChanges(outsider)[1]));
  await db.exec('reset role');
  await db.query('insert into auth.users(id) values ($1)',[newcomer.id]);
  await db.exec('set role service_role');
  const mf=new Miniflare(convertV4MiniflareOptions({...bundle,modules:true,cf:false,host:'127.0.0.1',
    name:'fallback',bindings:env,outboundService:bridge(fixture,stats)}));
  try{await rehearse(mf,fixture,expected);}finally{await mf.dispose();}
  assert.equal(stats.strictCommits,4);
  assert(stats.continuations>0);
  const {rows:[counts]}=await db.query(`select count(*) filter(where kind='profile')::int as participants,
    count(*) filter(where kind='map' and content->>'deletedAt' is null)::int as maps
    from public.harmonious_records`);
  assert(counts.participants>500&&counts.maps>100);
  Object.assign(stats,counts);
}finally{await fixture.db.close();}

// Keep the artifact out of release, preview and deploy paths. Never overwrite
// an existing artifact if its contents have changed.
const path=join(output,'worker-'+sha256+'.mjs');
try{await writeFile(path,bundle.script,{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
assert.equal(digest(await readFile(path)),sha256);
console.log(JSON.stringify({revision,sha256,path,...stats}));
