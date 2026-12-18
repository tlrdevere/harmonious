import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountError} from '../worker/account-policy.mjs';
import {alice,bob,memoryStore,seedActor,view,addNode} from './accounts.test.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const assets=await clientAssets(),store=memoryStore(),errors=[],writes=[],attempts=[];
await seedActor(store,alice);await seedActor(store,bob);
// Recreate a surviving placement using the same marker as the database
// rehearsal. Real client writes cannot give a new node this attribution.
const initial=await view(store,alice);
const retained=addNode(initial.workspace,alice,'An idea that I kept');
retained.deletedSource=true;retained.reuseMode='adapted';
const fixtureRecord=(kind,value)=>({kind,id:value.id,value});
await store.commit(alice.id,(await store.snapshot()).revision,[
  fixtureRecord('idea',initial.workspace.ideas.at(-1)),
  fixtureRecord('map',initial.workspace.maps[0])
]);
const before=await store.snapshot(),map=(await view(store,alice)).workspace.maps[0];
const token='server-only-session',pending=Promise.withResolvers();
let actor=alice;
const auth={
  identify:async()=>({actor,cookies:[],accessToken:token}),
  async signOutOthers(accessToken){
    attempts.push(accessToken);
    if(attempts.length===1){
      await pending.promise;
      throw new AccountError('Could not confirm sign-out on other devices. Please try again.',503);
    }
    if(attempts.length===2){
      const error=new AccountError('Please wait before signing out other sessions.',429);
      error.retryAfterSeconds=15;throw error;
    }
  }
};
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
try{
  const page=await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'});
  await page.clock.install();
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    if(req.method()!=='GET')writes.push([req.method(),url.pathname,req.postDataJSON()]);
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    const body=await response.text();
    if(body.includes(token))errors.push('A session token reached the browser');
    if(!response.ok&&url.pathname!=='/api/auth/signout-others')errors.push([url.pathname,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body});
  });
  const summary=page.locator('.account-menu > summary'),dialog=page.locator('#account-access-dialog');
  const signout=dialog.locator('#signout-others'),status=dialog.locator('#account-access-status');
  const open=async()=>{
    await summary.click();await page.locator('#account-access').press('Enter');
    await dialog.waitFor();
    assert.equal(await page.locator('.account-menu[open]').count(),0);
    assert(await dialog.evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)));
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth));
    assert.equal(await dialog.getByRole('button',{name:/delete account|close account|create account/i}).count(),0);
  };
  const checkClosed=async()=>{
    await dialog.waitFor({state:'hidden'});
    assert(await summary.evaluate(el=>el===document.activeElement));
  };
  await page.goto(env.APP_ORIGIN+'/#map='+map.id+'&layout=outline');
  const row=page.locator('[data-outline-node="'+retained.id+'"]:visible');
  assert.match(await row.innerText(),/Copied from \[Deleted User\]\./);
  await page.locator('[data-outline-action=add]:visible').first().click();
  const draft=page.locator('#child-title');
  await draft.fill('An unfinished thought');
  await open();
  assert.match(await dialog.innerText(),/email provider/i);
  assert.match(await dialog.innerText(),/until .*access expires/i);
  assert.match(await dialog.innerText(),/downloaded copies/i);
  await dialog.locator('#account-data summary').press('Enter');
  assert.match(await dialog.locator('#account-data').innerText(),/private record.*Independent copies/);
  assert.match(await dialog.innerText(),/Account closure isn’t available in the app yet/);
  await page.keyboard.press('Escape');await checkClosed();
  assert.deepEqual(writes,[]);

  // Repeated presses while the provider is responding should produce one request.
  await open();
  const first=page.waitForRequest(req=>req.url().endsWith('/api/auth/signout-others'));
  await signout.evaluate(el=>{el.click();el.click();});
  await first;
  await status.filter({hasText:/Signing out other devices/i}).waitFor();
  assert(await signout.isDisabled());
  await page.keyboard.press('Escape');await checkClosed();
  await open();
  assert.match(await status.innerText(),/Signing out other devices/i);
  assert(await signout.isDisabled(),'The first attempt is still in flight.');
  await signout.evaluate(el=>el.click());
  pending.resolve();
  await status.filter({hasText:/try again/i}).waitFor();
  assert(await signout.isEnabled());
  assert.deepEqual(attempts,[token]);
  await signout.press('Enter');
  await status.filter({hasText:/wait/i}).waitFor();
  assert(await signout.isDisabled());
  await page.keyboard.press('Escape');await checkClosed();
  await open();
  assert(await signout.isDisabled(),'Reopening the dialog must respect the provider delay.');
  assert.match(await status.innerText(),/wait/i);
  await page.clock.fastForward(16000);
  assert(await signout.isEnabled());
  await signout.press('Enter');
  await status.filter({hasText:/still signed in here/i}).waitFor();
  await dialog.locator('#account-access-close').click();await checkClosed();
  assert.equal(await summary.innerText(),alice.name);
  assert.equal(await draft.inputValue(),'An unfinished thought');
  await page.locator('#cancel-child').click();

  // A different login in another tab must not revoke that person's sessions.
  await page.setViewportSize({width:1280,height:800});
  await page.goto(env.APP_ORIGIN+'/#map='+map.id+'&layout=canvas');
  await open();
  actor={...bob,testAccount:true};
  await signout.click();
  await status.filter({hasText:/account changed/i}).waitFor();
  assert.deepEqual(attempts,[token,token,token]);
  await page.keyboard.press('Escape');await checkClosed();
  await page.goto(env.APP_ORIGIN+'/index.html#library=maps');
  await open();
  assert.equal(await summary.innerText(),bob.name);
  assert.match(await dialog.innerText(),/organizer/i);
  assert.match(await dialog.innerText(),/password/i);
  assert.doesNotMatch(await dialog.innerText(),/email provider/i);
  await page.keyboard.press('Escape');await checkClosed();
  const request=['POST','/api/auth/signout-others',{actorId:alice.id}];
  assert.deepEqual(writes,[request,request,request,request]);
  assert.deepEqual(await store.snapshot(),before);
  assert.deepEqual(errors,[]);
  console.log('Account access checks passed for session scope, retries, switched accounts, drafts, recovery guidance and keyboard focus.');
}finally{pending.resolve();await browser.close();}
