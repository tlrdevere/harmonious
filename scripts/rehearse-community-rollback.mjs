// From a full checkout with the release-check dependencies, run
// node scripts/rehearse-community-rollback.mjs. No hosted credentials,
// real sign-ins, invitation delivery or connections to a live installation.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {convertV4MiniflareOptions,Miniflare} from 'miniflare';
import {cloudflareBundle} from './build-cloudflare.mjs';
import {membershipFixture} from '../tests/community-membership-fixture.mjs';
import {communityTransport} from '../tests/community-fixture.mjs';
import {caps} from '../tests/facilitation-fixture.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {newId} from '../dist/workspace.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {PILOT_VERSION} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const prior='5ac881b2ddb107c53a74bb9c9f02b543e66e466f';
const digest=value=>createHash('sha256').update(value).digest('hex');
const git=(...args)=>execFileSync('git',args,{maxBuffer:32*1024*1024});
const core=caps+',map-deletion-v1,philosophy-v1,questionnaire-v1,large-library-v1,large-roster-v1,scoped-records-v1';
const capabilities=core+',community-maps-v1,community-membership-v1,community-workspace-v1,community-questionnaire-v1,community-conversations-v1,community-safety-v1';

// Use the old release's actual asset inventory, client and Worker together.
// Extract only application code from a fixed local commit. Keep the checkout
// and both build/ artifacts from the release runner untouched.
async function phase4(){
  const dir=await mkdtemp(join(tmpdir(),'harmonious-previous-'));
  try{
    const archive=git('archive',prior,'package.json','scripts','dist','worker');
    execFileSync('tar',['-xf','-','-C',dir],{input:archive});
    await symlink(join(process.cwd(),'node_modules'),join(dir,'node_modules'),'junction');
    const cmd="import {cloudflareBundle} from './scripts/build-cloudflare.mjs';process.stdout.write(await cloudflareBundle());";
    return execFileSync(process.execPath,['--input-type=module','-e',cmd],{cwd:dir,encoding:'utf8',maxBuffer:32*1024*1024});
  }finally{await rm(dir,{recursive:true,force:true});}
}

const {compatibility_date:compatibilityDate}=JSON.parse(await readFile('wrangler.jsonc','utf8'));
const builds={primary:await cloudflareBundle(),fallback:await cloudflareBundle({strictSaves:true}),phase4:await phase4()};
const hashes=Object.fromEntries(Object.entries(builds).map(([key,script])=>[key,digest(script)]));
assert.equal(new Set(Object.values(hashes)).size,3);
const {db,env,owner,guest,third,store}=await membershipFixture();
const adapter=communityTransport(db,env).store;
const actors=[owner,guest,third];
const commits={primary:0,fallback:0,phase4:0};
const privateCreates={primary:0,fallback:0};
const workers=new Set(),failures=[];
const absent=(data,markers)=>{
  const text=JSON.stringify(data);
  for(const marker of markers)assert(!text.includes(marker),'Unexpected data outside its audience');
};

// Resolve only the Auth and PostgREST calls used in this exercise. Never
// forward a request. No community RPC should be attempted with entry off.
async function localService(req,build,enabled){
  const url=new URL(req.url);
  assert.equal(url.origin,env.SUPABASE_URL);
  if(url.pathname==='/auth/v1/user'){
    const actor=actors.find(a=>req.headers.get('authorization')==='Bearer '+a.id);
    assert(actor);
    return Response.json({id:actor.id,email:actor.email,email_confirmed_at:'2026-01-01T00:00:00Z',user_metadata:{display_name:actor.name}});
  }
  assert.equal(req.headers.get('apikey'),env.SUPABASE_SECRET_KEY);
  if(url.pathname.startsWith('/rest/v1/rpc/harmonious_community_')){
    assert(enabled,'Disabled Worker attempted a community operation');
    const body=await req.text();
    if(url.pathname.endsWith('_community_save_private')){
      assert.equal(build,'primary','Strict fallback attempted independent community save');
    }
    if(/_community_save(?:_private)?$/.test(url.pathname)){
      const p=JSON.parse(body);
      const privateCreate=p.p_changes.some(c=>c.kind==='map'&&c.expectedRevision===0&&c.value.visibility==='private');
      if(privateCreate){
        assert.equal(url.pathname.endsWith('_private'),build==='primary');
        assert.equal(Object.hasOwn(p,'p_witness'),build==='primary');
        privateCreates[build]++;
      }else assert(!url.pathname.endsWith('_private'),'Dependent operations require a strict save');
    }
    return adapter.fetcher(req.url,{headers:Object.fromEntries(req.headers),body,method:req.method});
  }
  const p=await req.json();
  switch(url.pathname){
    case '/rest/v1/rpc/harmonious_account_snapshot':{
      const raw=await db.query('select public.harmonious_account_snapshot($1,$2,$3,$4) as data',
        [p.p_actor,JSON.stringify(p.p_changes),p.p_after&&JSON.stringify(p.p_after),p.p_limit]);
      return Response.json(raw.rows[0].data);
    }
    case '/rest/v1/rpc/harmonious_commit':
    case '/rest/v1/rpc/harmonious_commit_independent':{
      const independent=url.pathname.endsWith('_independent');
      if(build==='fallback')assert(!independent);
      commits[build]++;
      return Response.json(await store.commit(p.p_actor,p.p_generation,p.p_changes,independent));
    }
    case '/rest/v1/rpc/harmonious_activity_snapshot':
      return Response.json(await store.activitySnapshot(p.p_actor,p.p_open));
    case '/rest/v1/rpc/harmonious_facilitation_snapshot':
      return Response.json(await store.facilitationSnapshot(p.p_actor,p.p_manager,p.p_command,p.p_input));
    default:assert.fail('Unexpected service request '+url.pathname);
  }
}

function launch(build,enabled){
  const bindings={...env,MODERATION_ADMIN_ID:third.id};
  if(!enabled)delete bindings.COMMUNITY_MAPS;
  const worker=new Miniflare(convertV4MiniflareOptions({
    name:build,script:builds[build],modules:true,cf:false,host:'127.0.0.1',compatibilityDate,bindings,
    outboundService:async req=>{
      try{return await localService(req,build,enabled);}
      catch(error){failures.push(error);return new Response('{}',{status:500});}
    }
  }));
  workers.add(worker);
  const fetch=(person,path,options={})=>worker.dispatchFetch(env.APP_ORIGIN+path,{
    ...options,headers:{...options.headers,cookie:'__Host-harmonious-access='+person.id}
  });
  async function api(person,path,body,status=200,method=body?'POST':'GET'){
    const response=await fetch(person,'/api/'+path,{method,body:JSON.stringify(body),
      headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':build==='phase4'?core:capabilities}});
    if(failures.length)throw failures[0];
    const data=await response.json();
    assert.equal(response.status,status,[build,path,data.error].join(' '));
    assert.equal(response.headers.get('cache-control'),'no-store');
    return data;
  }
  const command=(person,path,input)=>api(person,'communities/'+path,{actorId:person.id,...input});
  const read=g=>api(g.person,'communities/'+g.communityId+'/workspace?'+new URLSearchParams(g.access));
  const act=(g,part,input,method)=>api(g.person,'communities/'+g.communityId+'/'+part,{...g.access,...input},200,method);
  return {api,fetch,command,read,act};
}
async function dispose(){
  await Promise.all([...workers].map(worker=>worker.dispose()));
  workers.clear();
}

async function member(client,person,communityId){
  const {communities}=await client.api(person,'communities');
  const {membershipId,permissionRevision}=communities.find(g=>g.id===communityId);
  return {person,communityId,access:{membershipId,permissionRevision}};
}
function change({workspace,actor,ownedKeys,revisions},edit){
  const owned=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const baseline=new Map(owned().map(r=>[accountKey(r.kind,r.id),structuredClone(r.value)]));
  edit(workspace,actor.id);
  return accountChanges(owned(),baseline,revisions);
}
async function map(writer,reader,g,title,share){
  let target;
  const changes=change(await writer.read(g),(ws,ownerId)=>{
    const m=createOwnedMap(ws,{ownerId,name:title});
    m.visibility='private';
    const n=createChildStatement(m.nodes,'status',newId('node')).node;
    n.title=title;m.nodes.push(n);synchronizeIdeas(ws,m);
    target={type:'node',mapId:m.id,nodeId:n.id};
  });
  await writer.act(g,'workspace',{changes},'PUT');
  assert((await reader.act(g,'workspace',{changes},'PUT')).replayed);
  if(share)await reader.act(g,'sharing',{mapId:target.mapId,visibility:'shared',expectedRevision:1});
  return target;
}

async function community(first,second,name){
  const {communityId}=await first.command(owner,'create',{name,purpose:'Discuss shared ideas.',requestId:crypto.randomUUID()});
  const a=await member(second,owner,communityId);
  const {code}=await second.command(owner,'invite',{communityId,...a.access,email:guest.email});
  const {invitationId}=await first.command(guest,'preview',{code});
  await first.command(guest,'join',{code,invitationId});
  const b=await member(second,guest,communityId);
  await first.act(a,'questionnaire',{enabled:true,version:PILOT_VERSION,expectedRevision:0});
  assert.equal((await second.read(b)).questionnaireSetting.enabled,true);
  const source=await map(first,second,a,name+' reading room',true);
  const own=await map(second,first,b,name+' village square',true);
  const hidden=await map(first,second,b,name+' private notes',false);
  absent(await first.read(a),[hidden.mapId,hidden.nodeId,'private notes']);
  const {comparisonThread:t}=await first.act(b,'comparisons',{aMapId:own.mapId,bMapId:source.mapId});
  const view=await second.read(b),question=name+' opening hours?';
  const changes=change(view,(ws,id)=>ws.discussions.push(makeDiscussion(ws,{kind:'interaction',action:'request_explanation',
    comparisonId:t.id,target:source,body:question,interaction:{mode:'inquiry',options:[]}},id)));
  const body={changes,discussionAudience:{[t.id]:{visibility:'shared',revision:view.revisions[accountKey('map',own.mapId)]}}};
  await second.act(b,'workspace',body,'PUT');
  assert((await first.act(b,'workspace',body,'PUT')).replayed);
  const inbox='communities/'+communityId+'/activity?'+new URLSearchParams(a.access);
  const {items,unreadCount}=await first.api(owner,inbox);
  assert.equal(unreadCount,1);assert.equal(items.length,1);assert.equal(items[0].body,question);
  return {a,b,inbox,source,own,hidden,markers:[name,communityId,a.access.membershipId,b.access.membershipId,
    source.mapId,source.nodeId,own.mapId,own.nodeId,hidden.mapId,hidden.nodeId,t.id,changes[0].id,question]};
}

// Fingerprint every community table, including alerts, admissions and audit.
// A successful personal save must not mutate the disabled installation.
async function fingerprints(){
  const {rows}=await db.query("select tablename from pg_tables where schemaname='public' and tablename like 'harmonious_communit%' order by tablename");
  assert(rows.some(r=>r.tablename==='harmonious_community_records'));
  const hashes={};
  for(const {tablename} of rows){
    assert(/^harmonious_[a-z_]+$/.test(tablename));
    const result=await db.query('select to_jsonb(t) data from public.'+tablename+' t order by to_jsonb(t)');
    hashes[tablename]=digest(JSON.stringify(result.rows));
  }
  return hashes;
}

// Open the bundle's own HTML, client, account controls and downloadable
// personal workspace. Browser requests stay on the fixture origin.
async function openClient(browser,client,markers,expectedName){
  const page=await browser.newPage({viewport:{width:1366,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>failures.push(error));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    try{
      const response=await client.fetch(guest,url.pathname+url.search,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()});
      const body=await response.text();
      if(url.pathname.startsWith('/api/')){
        assert(response.ok,url.pathname+' '+response.status);
        absent(body,markers);
      }
      await route.fulfill({body,status:response.status,headers:Object.fromEntries(response.headers)});
    }catch(error){failures.push(error);await route.abort();}
  });
  try{
    await page.goto(env.APP_ORIGIN+'/#library=maps');
    const menu=page.locator('.account-menu > summary');
    await page.locator('#library-workspace').waitFor();
    absent(await page.locator('body').innerText(),markers);
    assert(!await page.locator('#workspace-space').isVisible());
    await menu.press('Enter');
    assert(!await page.locator('#account-communities').isVisible());
    const download=page.waitForEvent('download',{timeout:15000});
    await page.locator('#download-workspace').press('Enter');
    const file=await download;
    const data=JSON.parse(await readFile(await file.path(),'utf8'));
    await file.delete();
    assert(data.maps.some(m=>m.name===expectedName&&m.ownerId===guest.id),'Personal export is missing the current map');
    absent(data,markers);
    if(failures.length)throw failures[0];
  }catch(error){throw failures[0]||error;}
  finally{await page.close();}
}

async function savePersonal(client,person,name,share=false){
  const view=await client.api(person,'workspace');
  const changes=change(view,ws=>{
    const mine=ws.maps.find(m=>m.ownerId===person.id);
    mine.name=name;
    if(share)mine.visibility='shared';
  });
  await client.api(person,'workspace',{changes},200,'PUT');
}

const ordinary='Public beta walkability map';
async function disabled(build,browser,oak,markers,previous){
  const client=launch(build,false);
  const actorId=guest.id,{communityId,access}=oak.b;
  const base='communities/'+communityId;
  const attempts=[
    ['communities'],['communities/detail',{actorId,communityId,...access}],
    [base+'/maps'],
    [base+'/workspace?'+new URLSearchParams(access)],[base+'/workspace',{...access,changes:[]}],
    [base+'/sharing',{...access,mapId:oak.own.mapId,visibility:'private',expectedRevision:2}],
    [base+'/questionnaire',{...oak.a.access,enabled:false,version:PILOT_VERSION,expectedRevision:1},owner],
    [base+'/comparisons',{...access,aMapId:oak.own.mapId,bMapId:oak.source.mapId}],
    [base+'/activity?'+new URLSearchParams(access)],
    ['communities/retained/list',{actorId}],['communities/contacts/block',{actorId,communityId,...access,targetId:oak.a.access.membershipId}],
    ['communities/moderation/list',{actorId:third.id,query:'',offset:0},third]
  ];
  for(const [path,body,person=guest] of attempts){
    const data=await client.api(person,path,body,404,path===base+'/workspace'?'PUT':undefined);
    assert.deepEqual(Object.keys(data),['error']);absent(data,markers);
  }
  for(const person of actors){
    const session=await client.api(person,'session');
    assert(!session.communities);assert.equal(session.signup.mode,'public');
    const workspace=await client.api(person,'workspace');
    const activity=await client.api(person,'activity');
    assert.equal(activity.unreadCount,0);
    absent([session,workspace,activity],markers);
    // The same map remains visible to an unblocked reader.
    const seesShare=workspace.workspace.maps.some(m=>m.name===ordinary);
    assert.equal(seesShare,person!==guest);
    if(person===guest&&previous)assert(workspace.workspace.maps.some(m=>m.name===previous));
  }
  const personal='Private beta work in '+build;
  const previousCommits=commits[build];
  await savePersonal(client,guest,personal);
  assert(commits[build]>previousCommits);
  await openClient(browser,client,[...markers,ordinary],personal);
  await dispose();
  return {personal,denials:attempts.length};
}

async function rehearse(){
  const primary=launch('primary',true),fallback=launch('fallback',true);
  await savePersonal(primary,owner,ordinary,true);
  assert((await fallback.api(guest,'workspace')).workspace.maps.some(m=>m.name===ordinary));
  const oak=await community(primary,fallback,'Oak Street'),river=await community(fallback,primary,'River Club');
  absent(await primary.read(oak.a),river.markers);
  absent(await fallback.read(river.b),oak.markers);
  const markers=[...oak.markers,...river.markers];
  absent(await primary.api(guest,'workspace'),markers);
  const {blocked}=await fallback.command(guest,'contacts/block',{
    communityId:oak.b.communityId,...oak.b.access,targetId:oak.a.access.membershipId
  });
  assert(blocked);
  for(const client of [primary,fallback]){
    for(const {a,b,source,inbox} of [oak,river]){
      absent(await client.read(b),[source.mapId]);
      assert.deepEqual((await client.api(owner,inbox)).items,[]);
      const inspection=await client.command(third,'moderation/inspect',{communityId:a.communityId,mapId:source.mapId});
      assert.equal(inspection.id,source.mapId);
      absent(inspection,['opening hours?']);
    }
  }
  await dispose();
  const before=await fingerprints();
  const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
  const denials={};
  try{
    let previous;
    for(const build of ['primary','fallback','phase4']){
      const result=await disabled(build,browser,oak,markers,previous);
      previous=result.personal;denials[build]=result.denials;
      assert.deepEqual(await fingerprints(),before);
    }
    const restored=launch('primary',true);
    assert((await restored.api(guest,'workspace')).workspace.maps.some(m=>m.name===previous));
    for(const {b,source,inbox,own,hidden} of [oak,river]){
      const view=await restored.read(b);
      assert(view.questionnaireSetting.enabled);
      for(const [map,visibility] of [[hidden,'private'],[own,'shared']])
        assert(view.workspace.maps.some(m=>m.id===map.mapId&&m.ownerId===b.access.membershipId&&m.visibility===visibility));
      absent(view,[source.mapId]);
      assert.deepEqual((await restored.api(owner,inbox)).items,[]);
    }
  }finally{await browser.close();}
  assert.deepEqual(failures,[]);
  assert.deepEqual(privateCreates,{primary:3,fallback:3});
  const migrations=(await readdir('supabase/migrations')).filter(name=>name.endsWith('.sql')).sort();
  console.log(JSON.stringify({
    checkout:git('rev-parse','HEAD').toString().trim(),prior,hashes,commits,privateCreates,denials,migrations:migrations.length,
    lastMigration:migrations.at(-1),communityTablesUnchanged:Object.keys(before).length,
    enabledPairs:2,disabledClients:3,isolatedPersonalDownloads:3,blockPreserved:true
  }));
}
try{await rehearse();}
finally{try{await dispose();}finally{await db.close();}}
