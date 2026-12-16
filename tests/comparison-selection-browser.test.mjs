import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createOwnedMap} from '../dist/adoption.mjs';
import {clientAssets} from '../scripts/client-assets.mjs';
import {deleteAccountMap,handleAccountAPI} from '../worker/account-api.mjs';
import {alice,bob,edit,memoryStore,seedActor,view} from './accounts.test.mjs';

const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT||resolve('node_modules/playwright/index.mjs')));
const store=memoryStore(),assets=await clientAssets(),errors=[],writes=[];
const newcomer={id:crypto.randomUUID(),name:'Casey'};
for(const actor of [alice,bob,newcomer])await seedActor(store,actor);
const starter=(await store.snapshot()).records.find(r=>r.kind==='map'&&r.ownerId===newcomer.id);
await deleteAccountMap(store,newcomer,{id:starter.id,expectedRevision:starter.revision});
await edit(store,alice,ws=>{
  const own=ws.maps.find(m=>m.ownerId===alice.id);own.name='My worldview';
  createOwnedMap(ws,{ownerId:alice.id,name:'Local projects'}).visibility='private';
});
await edit(store,bob,ws=>{
  const own=ws.maps.find(m=>m.ownerId===bob.id);own.name='My worldview';own.visibility='shared';
  createOwnedMap(ws,{ownerId:bob.id,name:'Second source'}).visibility='shared';
});
const maps=(await view(store,alice)).workspace.maps;
const [mine,otherMine]=maps.filter(m=>m.ownerId===alice.id).sort((a,b)=>b.name.localeCompare(a.name));
const [shared,otherShared]=maps.filter(m=>m.ownerId===bob.id).sort((a,b)=>a.name.localeCompare(b.name));
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const auth={env,identify:async request=>({actor:request.headers.has('x-new-member')?newcomer:alice,cookies:[]})};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,env.APP_ORIGIN);
    if(url.pathname.startsWith('/api/')){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const request=new Request(url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
      if(url.pathname==='/api/comparisons'&&req.method==='POST')writes.push(await request.clone().json());
      const result=await handleAccountAPI(request,env,{store,auth});
      if(!result.ok)errors.push([url.pathname,result.status]);
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());return;
    }
    const asset=assets[url.pathname];
    res.writeHead(asset?200:404,{'content-type':asset?.type||'text/plain'});res.end(asset?.body||'');
  }catch(error){errors.push(error.message);res.writeHead(500);res.end();}
});
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
env.APP_ORIGIN='http://127.0.0.1:'+server.address().port;
try{
  const page=await browser.newPage({viewport:{width:320,height:780},reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));
  const visit=async route=>page.goto(env.APP_ORIGIN+'/?visit='+crypto.randomUUID()+'#'+route);
  const a=page.locator('#compare-map-a'),b=page.locator('#compare-map-b'),start=page.locator('#start-comparison');
  const compare=async id=>{
    await page.locator('#library-results [data-map="'+id+'"]').getByRole('button',{name:'Compare with my map',exact:true}).click();
    await page.locator('#comparison-map-setup').waitFor();
  };
  const cancel=async()=>{
    await page.locator('#cancel-comparison-setup').click();
    await page.locator('#comparison-map-setup').waitFor({state:'hidden'});
  };
  const search=page.locator('#comparison-map-search');
  const assertFixed=async()=>{
    await search.waitFor();assert.equal(await b.inputValue(),shared.id);assert(await b.isDisabled());
    assert.deepEqual(new Set(await a.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value))),new Set(['',mine.id,otherMine.id]));
    assert.equal(await a.inputValue(),'');assert(await start.isDisabled());
    for(const id of ['a','b']){const rect=await page.locator('#compare-map-'+id).boundingBox();assert(rect.x>=0&&rect.x+rect.width<=320);}
  };
  await visit('library=maps');
  await page.locator('#library-create').getByRole('button',{name:'Create map',exact:true}).click();
  const visibility=page.locator('#map-visibility'),help=page.locator('#map-audience'),name=page.locator('#map-name-input');
  const confirm=page.locator('#confirm-map'),badge=page.locator('#comparison-context-state');
  assert.equal(await visibility.inputValue(),'private');
  assert.match(await help.innerText(),/Only you.*nodes you create in replies.*Conversations stay between map owners/);
  await visibility.selectOption('shared');
  assert.equal(await confirm.innerText(),'Create shared map');
  await name.fill('A new map');await name.press('Enter');
  assert(await visibility.evaluate(el=>document.activeElement===el));
  await name.evaluate(el=>el.form.requestSubmit());
  assert(await visibility.isVisible(),'An implicit form submission cannot create a shared map.');
  assert(await help.evaluate(el=>el.closest('dialog').scrollWidth<=el.closest('dialog').clientWidth));
  await page.locator('#map-start-input').selectOption('questionnaire');
  assert(await visibility.isDisabled());assert.equal(await visibility.inputValue(),'private');
  assert.match(await help.innerText(),/draft is private/);
  await page.locator('#map-type-input').selectOption('reference');
  assert(await visibility.isEnabled());assert.equal(await confirm.innerText(),'Create map');
  await page.locator('#close-map-dialog').click();
  await visit('map='+mine.id);await page.locator('#map-settings').click();
  assert.equal(await page.locator('#map-dialog-title').innerText(),'Map name and sharing');
  await visibility.selectOption('shared');
  assert.equal(await confirm.innerText(),'Share map');
  assert.match(await help.innerText(),/earlier messages.*Only the two map owners/);
  await name.evaluate(el=>el.form.requestSubmit());
  assert(await visibility.isVisible(),'An implicit form submission cannot change who sees an existing map.');
  await page.locator('#close-map-dialog').click();
  await visit('library=comparisons');
  await page.getByRole('button',{name:'Choose maps',exact:true}).click();
  await a.selectOption(mine.id);await b.selectOption(mine.id);assert(await start.isDisabled());
  await a.selectOption(shared.id);await b.selectOption(otherShared.id);assert(await start.isDisabled());
  await a.selectOption(mine.id);await b.selectOption(otherMine.id);assert(await start.isEnabled());
  assert.equal(writes.length,0);
  await visit('library=comparisons&browse=list');
  await page.locator('#library-search').fill('Bob');await compare(shared.id);await assertFixed();
  await search.fill('local');await a.selectOption(otherMine.id);assert(await start.isEnabled());
  await search.fill('unknown');assert(await start.isDisabled());assert.equal(await a.inputValue(),'');
  await cancel();assert.equal(await page.locator('#library-search').inputValue(),'Bob');assert.equal(writes.length,0);
  await visit('source='+shared.id);
  const reader=page.locator('#discover-workspace').getByRole('button',{name:'Compare with my map',exact:true});
  await reader.click();await assertFixed();await cancel();await reader.waitFor();assert.equal(writes.length,0);
  await reader.click();await search.waitFor();await a.selectOption(mine.id);
  assert.match(await page.locator('#comparison-map-details-a').innerText(),/Alice · Private/);
  assert.match(await page.locator('#comparison-map-details-b').innerText(),/Bob · Shared/);
  assert.match(await page.locator('#comparison-map-help').innerText(),/Only you.*earlier messages/);
  assert.equal(await start.innerText(),'Create comparison');
  await start.click();await start.waitFor({state:'hidden'});await page.waitForURL(url=>url.hash.includes('comparison='));
  const saved=(await view(store,alice)).workspace,thread=saved.comparisonThreads[0];
  assert.equal(writes.length,1);assert.equal(saved.comparisonThreads.length,1);
  assert.equal(saved.maps.find(m=>m.id===mine.id).visibility,'private');
  await badge.filter({hasText:'Only you'}).waitFor();
  await page.setViewportSize({width:1280,height:900});await visit('library=comparisons');
  await page.getByRole('button',{name:'Choose maps',exact:true}).click();
  await a.selectOption(thread.bMapId);await b.selectOption(thread.aMapId);
  assert.equal(await start.innerText(),'Open comparison');await start.click();
  await start.waitFor({state:'hidden'});await page.waitForURL(url=>url.hash.includes(thread.id));
  assert.deepEqual([await a.inputValue(),await b.inputValue()],[thread.aMapId,thread.bMapId]);
  assert.equal(writes.length,1,'A reversed pair opens the saved thread without another write');
  await edit(store,alice,ws=>{ws.maps.find(m=>m.id===mine.id).visibility='shared';});
  await visit('comparison='+thread.id+'&layout=canvas');
  await badge.filter({hasText:'Both map owners only'}).waitFor();
  await edit(store,alice,ws=>{ws.maps.find(m=>m.id===mine.id).visibility='private';});
  await visit('library=comparisons&browse=list');await compare(shared.id);await a.selectOption(mine.id);
  await edit(store,bob,ws=>{ws.maps.find(m=>m.id===shared.id).visibility='private';});
  await start.click();await page.locator('#comparison-map-help').filter({hasText:'no longer available'}).waitFor();
  assert(await start.isDisabled());assert.equal(await b.inputValue(),'');assert.equal(writes.length,1);
  await cancel();assert.equal(await page.locator('#library-results [data-map="'+shared.id+'"]').count(),0);
  await page.setExtraHTTPHeaders({'x-new-member':'true'});await visit('library=comparisons&browse=list');
  await compare(otherShared.id);await page.getByRole('button',{name:'Create my first map',exact:true}).waitFor();
  await cancel();await page.locator('#library-results').waitFor();assert.equal(writes.length,1);
  // Cancel after a source disappears in the reader must not resurrect it or
  // leave the user in an empty setup with no way back.
  await page.setExtraHTTPHeaders({});await visit('library=comparisons&browse=list');
  await page.locator('#library-search').fill('Bob');
  await page.locator('#library-results [data-map="'+otherShared.id+'"]').getByRole('button',{name:'View map'}).click();
  await reader.click();await search.waitFor();await a.selectOption(mine.id);
  await edit(store,bob,ws=>{ws.maps.find(m=>m.id===otherShared.id).visibility='private';});
  // Cancel directly, before the next account poll or a Create attempt.
  await cancel();await page.locator('#library-workspace').waitFor();
  assert.equal(await page.locator('#library-search').inputValue(),'Bob');
  assert.equal(await page.locator('#library-results [data-map]').count(),0);
  assert.match(await page.locator('#workspace-message').innerText(),/unavailable|no longer available/);
  assert.equal(writes.length,1);
  assert.deepEqual(errors,[]);
  console.log('Comparison selection, visibility, cancellation, saved orientation and access checks passed.');
}finally{await browser.close();server.close();}
