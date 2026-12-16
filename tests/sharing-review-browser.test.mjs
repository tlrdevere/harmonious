import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {alice,bob,edit,memoryStore,seedActor,view} from './accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const assets=await clientAssets(),store=memoryStore(),errors=[],writes=[];
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
let actor=alice,loseResponse=false;
const auth={identify:async()=>({actor,cookies:[]})};
await seedActor(store,alice);await seedActor(store,bob);
const mine=(await view(store,alice)).workspace.maps[0].id;
const read=async(who,id)=>(await view(store,who)).workspace.maps.find(m=>m.id===id&&!m.unavailable);
const update=fn=>edit(store,alice,ws=>{
  const map=ws.maps.find(m=>m.id===mine);fn(map,ws);synchronizeIdeas(ws,map);
});
const title='A shared map with a long name for reading on a narrow phone';
await update(map=>{map.name=title;startQuestionnaire(map);});
await update(map=>submitQuestionnaire(map,{4:{rating:4,note:'A personal note'},5:{rating:3},6:{rating:4},9:{rating:3}}));
let other;
await update((map,ws)=>{
  map.visibility='shared';
  other=createOwnedMap(ws,{name:title,ownerId:alice.id,mapType:'reference'});
  other.visibility='shared';
  createOwnedMap(ws,{name:'Private draft',ownerId:alice.id}).visibility='private';
});
await edit(store,bob,ws=>{
  const foreign=ws.maps.find(m=>m.ownerId===bob.id);
  foreign.name='Another member’s map';foreign.visibility='shared';
});

const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
try{
  const page=await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    const write=req.method()==='PUT'&&url.pathname==='/api/workspace';
    if(write)writes.push(req.postDataJSON().changes);
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    if(!response.ok)errors.push([url.pathname,response.status]);
    if(write&&loseResponse){loseResponse=false;return route.abort();}
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  const summary=page.locator('.account-menu summary'),dialog=page.locator('#sharing-review');
  const open=async()=>{
    await summary.click();await page.locator('#review-sharing').press('Enter');
    await dialog.locator('h3').first().waitFor();
  };
  const row=id=>dialog.locator('[data-map="'+id+'"]');
  const choose=id=>row(id).getByRole('button',{name:/Make private/}).click();
  const confirm=()=>dialog.getByRole('button',{name:'Make private',exact:true}).click();
  const status=dialog.getByRole('status');
  await page.goto(env.APP_ORIGIN+'/#library=maps');
  await open();
  assert.equal(await dialog.locator('li').count(),2);
  assert.match(await dialog.innerText(),/Anyone can join.*people who join later/);
  assert.doesNotMatch(await dialog.innerText(),/A personal note|Private draft|Another member/);
  assert.match(await row(mine).innerText(),/4 answers · 1 note · On the Compass/);
  assert.match(await row(other.id).innerText(),/Reference map/);
  assert(await dialog.locator('.sharing-body').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const body=dialog.getByRole('region',{name:'Review sharing'});
  assert(await body.evaluate(el=>el===document.activeElement&&el.scrollWidth<=el.clientWidth));
  await page.keyboard.press('PageDown');
  await page.waitForFunction(()=>document.querySelector('.sharing-body').scrollTop>0);
  await page.setViewportSize({width:568,height:320});
  await choose(mine);
  assert.match(await dialog.innerText(),/copied notes and ratings/);
  assert(await dialog.locator('section h3:focus').isVisible());
  await page.keyboard.press('Tab');
  assert(await dialog.getByRole('button',{name:'Cancel'}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Tab');
  const details=await dialog.locator('section .primary:focus').evaluate(el=>{
    const rect=el.getBoundingClientRect();
    if(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)!==el)return '';
    return el.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id).textContent).join(' ');
  });
  assert(details.includes(title)&&details.includes('4 answers')&&details.includes('copied notes and ratings'));
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert(await row(mine).locator('button:focus').isVisible());
  await page.setViewportSize({width:320,height:640});
  await page.evaluate(()=>document.documentElement.style.fontSize='');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert(await summary.evaluate(el=>el===document.activeElement));
  assert.equal(writes.length,0);
  await open();await choose(mine);
  // A concurrent edit must be reviewed again even if the owner is the same.
  await update(map=>{map.name='Renamed in another session';map.revision++;});
  await confirm();
  const recheck=dialog.getByRole('button',{name:'Check again'});
  await recheck.waitFor();assert.equal(writes.length,0);
  await recheck.click();await row(mine).filter({hasText:'Renamed in another session'}).waitFor();
  await choose(mine);await confirm();
  await status.filter({hasText:'is private'}).waitFor();
  assert.equal(writes.length,1);assert.equal(writes[0].length,1);assert.equal(writes[0][0].id,mine);
  assert.equal(await read(bob,mine),undefined);
  assert.equal((await read(alice,mine)).visibility,'private');
  assert.equal((await read(bob,other.id)).visibility,'shared');
  assert.equal(await dialog.locator('li').count(),1);

  await row(other.id).getByRole('button',{name:/Open map/}).click();
  await page.waitForURL(url=>url.hash.includes(other.id));
  // Reading the sharing list while a child is unfinished must not save,
  // replace or silently discard the owner's draft.
  await page.locator('[data-outline-action=add]:visible').first().click();
  await page.locator('#child-title').fill('A thought in progress');
  await open();await choose(other.id);await confirm();
  await status.filter({hasText:'Finish your current edit'}).waitFor();
  await dialog.getByRole('button',{name:'Close'}).click();
  assert.equal(await page.locator('#child-title').inputValue(),'A thought in progress');
  assert.equal(writes.length,1);
  await page.locator('#cancel-child').click();
  await page.setViewportSize({width:1280,height:800});
  await open();await choose(other.id);loseResponse=true;await confirm();
  await recheck.click();
  await dialog.getByText('No shared maps',{exact:true}).waitFor();
  assert.match(await page.locator('#map-person').textContent(),/Only you/,'The open map must also show the acknowledged visibility.');
  assert.equal(await read(bob,other.id),undefined);
  assert.equal(writes.length,2,'Checking an uncertain save must never replay the write');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  // Switched sessions cannot show the other account’s sharing list.
  actor=bob;await summary.click();await page.locator('#review-sharing').click();
  await recheck.waitFor();assert.doesNotMatch(await dialog.innerText(),/Another member/);
  assert.deepEqual(errors,[]);
  console.log('Sharing review passed for owner scope, consent, questionnaire privacy, keyboard, narrow layout, stale reviews and lost acknowledgements.');
}finally{await browser.close();}
