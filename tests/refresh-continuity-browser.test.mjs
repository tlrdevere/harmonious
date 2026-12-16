import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI,startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,view} from './accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {startQuestionnaire,submitQuestionnaire,changeQuestionnaireAnswer} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const assets=await clientAssets(),store=memoryStore();
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const auth={identify:async()=>({actor:alice,cookies:[]})};
await seedActor(store,alice);await seedActor(store,bob);
const starter=async actor=>(await view(store,actor)).workspace.maps.find(m=>m.ownerId===actor.id).id;
const mine=await starter(alice),shared=await starter(bob);
const update=fn=>edit(store,bob,ws=>{
  const map=ws.maps.find(m=>m.id===shared);fn(map,ws);synchronizeIdeas(ws,map);
});
await update(map=>{map.name='Public priorities';startQuestionnaire(map);});
await update(map=>submitQuestionnaire(map,{
  4:{rating:4,note:'Initial answer. '.repeat(120)},5:{rating:3},6:{rating:4},9:{rating:3,note:'A longer concluding note. '.repeat(100)}
}));
await update((map,ws)=>{
  map.visibility='shared';
  for(let n=0;n<15;n++)createOwnedMap(ws,{name:'Other map '+n,ownerId:bob.id}).visibility='shared';
});
const {comparisonThread:thread}=await startAccountComparison(store,alice.id,{aMapId:mine,bMapId:shared});
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors=[],writes=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    if(req.method()!=='GET'&&url.pathname==='/api/workspace')writes.push(req.method());
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    if(!response.ok)errors.push([url.pathname,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  await page.clock.install();
  const library=page.locator('#library-workspace'),search=library.locator('#library-search');
  const focus=async control=>assert(await control.evaluate(el=>el===document.activeElement),'Expected keyboard focus on '+control);
  const top=control=>control.evaluate(el=>el.getBoundingClientRect().top);
  const poll=async()=>{
    // Wait for the scheduled account read and the resulting rebuild, not just the HTTP response.
    const before=await library.locator('#library-results > *').first().elementHandle();
    await page.clock.fastForward(31000);await before.waitForElementState('hidden');
    assert.deepEqual(errors,[]);
  };
  await page.goto(env.APP_ORIGIN+'/#library=comparisons');
  const pair=library.locator('[data-comparison="'+thread.id+'"]');
  const conversations=pair.locator('.library-conversations');
  await conversations.focus();await poll();await focus(conversations);
  await page.keyboard.press('Tab');await focus(pair.getByRole('button',{name:'Open comparison'}));

  await library.locator('#home-explore').click();
  await search.fill('Public');await search.press('ArrowLeft');
  await poll();await focus(search);
  assert.equal(await search.evaluate(el=>el.selectionStart),5);
  await search.fill('');
  const map=library.locator('[data-map="'+shared+'"]');
  const open=map.getByRole('button',{name:'View map'});
  await open.focus();
  const listPosition=await top(open);
  await update((map,ws)=>{createOwnedMap(ws,{name:'New arrival',ownerId:bob.id}).visibility='shared';});
  await poll();await focus(open);
  assert(Math.abs(await top(open)-listPosition)<=1,'Inserting earlier results should not displace the focused map.');
  await page.keyboard.press('Tab');await focus(map.getByRole('button',{name:'Compare with my map'}));

  await library.locator('#discovery-compass').click();
  const choice=library.locator('.compass-map-choice');
  await choice.focus();await poll();await focus(choice);
  await page.keyboard.press('Enter');
  const summary=library.locator('.compass-answers summary'),heading=library.locator('.compass-detail h3');
  await focus(heading);
  await summary.press('Enter');await poll();await focus(summary);
  assert(await library.locator('.compass-answers[open]').isVisible());
  await page.keyboard.press('Tab');await focus(library.getByRole('button',{name:'All plotted maps'}));

  await page.setViewportSize({width:320,height:640});
  await summary.focus();
  const answer=library.locator('.compass-answer').nth(1);
  await answer.evaluate(el=>el.scrollIntoView({block:'start'}));
  const reading=await top(answer);
  assert(await top(summary)<0,'The reader scrolled past the focused summary.');
  await update(map=>changeQuestionnaireAnswer(map,4,3,'Updated answer. '.repeat(20)));
  await poll();await focus(summary);
  assert(await library.locator('.compass-answers[open]').isVisible());
  assert.match(await library.innerText(),/Updated answer/);assert.doesNotMatch(await library.innerText(),/Initial answer/);
  assert(Math.abs(await top(answer)-reading)<=1,'A shorter note above the current answer must not move the reader.');
  await page.keyboard.press('Enter');await poll();await focus(summary);
  assert.equal(await library.locator('.compass-answers[open]').count(),0);
  await page.keyboard.press('Enter');
  await update(map=>{map.visibility='private';});
  await poll();await focus(heading);
  assert.equal(await library.locator('.compass-answers').count(),0);
  assert.doesNotMatch(await library.textContent(),/Public priorities|Updated answer|concluding note/);
  assert.deepEqual(writes,[]);
  console.log('Library and Compass preserve keyboard focus, expanded answers and reading position through live refresh and discard withdrawn content.');
}finally{await browser.close();}
