// Browser-side timings. Only the local client assets and the in-process Worker
// are reachable. Each trial uses a fresh browser context and a fictional session.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from './client-assets.mjs';
import {levels,reader,scaleFixture} from '../tests/scale-fixture.mjs';
import {bob} from '../tests/facilitation-fixture.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER});
const assets=await clientAssets();
const auth={identify:async()=>({actor:bob,cookies:[]})};
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',
  SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};

// Isolate discovery rendering from database cost. Vary both axes, including
// coincident points. One respondent per shared questionnaire, four answers each.
function compassStore(count){
  const records=[];
  function add(ownerId,kind,value){records.push({kind,id:value.id,value,ownerId,revision:1});}
  for(const change of initialAccountChanges(bob))add(bob.id,change.kind,change.value);
  for(let i=0;i<count;i++){
    const actor=reader(i+1),map=initialAccountChanges(actor)[1].value;
    const answers=Object.fromEntries([4,9,5,6].map((id,n)=>[id,{rating:1+Math.floor(i/5**n)%5}]));
    submitQuestionnaire(startQuestionnaire(map),answers);
    map.name='Shared responses '+(i+1);
    map.visibility='shared';
    const ws={ideas:[]};
    synchronizeIdeas(ws,map);
    add(actor.id,'profile',actor);
    add(actor.id,'map',map);
    for(const idea of ws.ideas)add(actor.id,'idea',idea);
  }
  const snapshot=async()=>({records,revision:1});
  return {snapshot,activity:async()=>({...await snapshot(),events:[],mutes:[]})};
}

async function trial(store,count=0,iteration=0){
  const page=await browser.newPage(),errors=[],stats={assetBytes:0};
  try{
    const session=await page.context().newCDPSession(page);
    const heap=async()=>{
      await session.send('HeapProfiler.collectGarbage');
      return (await session.send('Runtime.getHeapUsage')).usedSize;
    };
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==env.APP_ORIGIN)return route.abort();
      if(!url.pathname.startsWith('/api/')){
        const asset=assets[url.pathname];
        if(!asset)return route.fulfill({status:404});
        stats.assetBytes+=Buffer.byteLength(asset.body);
        return route.fulfill({body:asset.body,contentType:asset.type});
      }
      const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
      if(!response.ok)errors.push([url.pathname,response.status]);
      const body=await response.text();
      if(url.pathname==='/api/workspace'&&req.method()==='GET')stats.workspaceBytes=Buffer.byteLength(body);
      await route.fulfill({status:response.status,contentType:'application/json',body});
    });
    const frames=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(performance.now())))));
    const start=performance.now();
    await page.goto(env.APP_ORIGIN+'/#library='+(count?'comparisons&browse=list':'maps'));
    await page.locator('#library-results .library-card').first().waitFor();
    await frames();
    stats.libraryMs=performance.now()-start;
    stats.libraryHeapBytes=await heap();
    const click=async selector=>{
      const start=await page.locator(selector).evaluate(button=>{
        const time=performance.now();
        button.click();
        return time;
      });
      return await frames()-start;
    };
    if(count){
      stats.compassMs=await click('#discovery-compass');
      assert.equal(await page.locator('.compass-map-choice').count(),count);
      stats.points=await page.locator('.compass-point').count();
      stats.compassHeapBytes=await heap();
    }else{
      stats.mapMs=await click('#library-results .library-card button:first-of-type');
      await page.locator('#cards .node').first().waitFor();
      stats.mapHeapBytes=await heap();
      await page.locator('#map-settings').click();
      await page.locator('#map-name-input').fill('My edited map '+iteration);
      const saved=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='PUT');
      const begin=performance.now();
      await page.locator('#confirm-map').evaluate(button=>button.click());
      assert.equal((await saved).status(),200);
      await page.locator('#storage-status').filter({hasText:'All changes saved'}).waitFor({state:'attached'});
      stats.autosaveMs=performance.now()-begin;
    }
    assert.deepEqual(errors,[]);
    return stats;
  }finally{
    await page.close();
  }
}

async function report(store,dataset,count=0){
  const samples=[];
  for(let i=0;i<3;i++)samples.push(await trial(store,count,i));
  for(const key of Object.keys(samples[0]))dataset[key]=Number(samples.map(s=>s[key]).sort((a,b)=>a-b)[1].toFixed(1));
  console.log(JSON.stringify(dataset));
}
try{
  // The full snapshot fails locally at 100,000 maps. Never substitute synthetic
  // browser timings for a failed account open.
  for(const [participants,maps] of levels.slice(0,3)){
    const {db,store}=await scaleFixture(participants,maps);
    try{await report(store,{participants,maps});}finally{await db.close();}
  }
  for(const shared of [10,100,1000])await report(compassStore(shared),{shared},shared);
}finally{
  await browser.close();
}
