/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
For previously released MIT material, see LICENSES/MIT.txt.
*/
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {PILOT_ITEMS,startQuestionnaire,saveQuestionnaireDraft} from '../dist/questionnaire-model.mjs';
import {clientAssets} from '../scripts/client-assets.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';
import {handleAccountAPI,accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {memoryStore,edit,addNode} from './accounts.test.mjs';

// A local Auth double exercises the real Worker and account projection. It
// cannot send mail or create hosted identities.
const existing={id:'11111111-1111-4111-8111-111111111111',email:'returning@example.test',email_confirmed_at:'2026-10-23',user_metadata:{display_name:'Original name'}},pending={id:'22222222-2222-4222-8222-222222222222',email:'pending@example.test',email_confirmed_at:null,user_metadata:{display_name:'First pending name'}};
const users=new Map([[existing.email,existing],[pending.email,pending]]),sessions=new Map(),store=memoryStore(),errors=[],sends=[],verifies=[],failSend=new Map(),failVerify=new Map(),holdSend=new Map(),holdVerify=new Map();let env;
await accountWorkspace(store,{id:existing.id,name:'Saved display name'});
await edit(store,{id:existing.id},w=>{w.maps[0].name='Returning map';});
const initial=(await accountWorkspace(store,{id:existing.id})).workspace,map=initial.maps[0];
const revoked=new Set();
const authFetch=async(url,options)=>{
 const path=new URL(url).pathname.replace('/auth/v1/',''),body=options.body?JSON.parse(options.body):null;
 if(path==='otp'){
  sends.push(body);if(holdSend.has(body.email))await holdSend.get(body.email);
  if(failSend.has(body.email))return Response.json({code:'temporary_error'},{status:failSend.get(body.email)});
  let user=users.get(body.email);if(!user&&!body.create_user)return Response.json({code:'otp_disabled'},{status:422});
  if(!user){user={id:crypto.randomUUID(),email:body.email,email_confirmed_at:null,user_metadata:body.data||{}};users.set(user.email,user);}
  else if(!user.email_confirmed_at&&body.data)user.user_metadata={...user.user_metadata,...body.data};
  return Response.json({});
 }
 if(path==='verify'){
  verifies.push(body);if(holdVerify.has(body.email))await holdVerify.get(body.email);
  if(failVerify.has(body.email))return Response.json({},{status:failVerify.get(body.email)});
  const user=users.get(body.email);if(!user||body.token!=='123456')return Response.json({code:'otp_expired'},{status:403});
  user.email_confirmed_at||='2026-10-23';const token=crypto.randomUUID();sessions.set(token,user);return Response.json({user,access_token:token,refresh_token:token,expires_in:3600});
 }
 if(path==='user'){const user=sessions.get(options.headers.authorization?.replace('Bearer ',''));return Response.json(user||{},{status:user?200:401});}
 if(path==='logout'){
  const current=options.headers.authorization?.replace('Bearer ',''),scope=new URL(url).searchParams.get('scope');
  if(scope==='others'){
   for(const [token,user] of sessions)if(token!==current&&sessions.get(current)===user)revoked.add(token);
  }else if(scope==='local')sessions.delete(current);
  else throw Error('Unexpected sign-out scope');
  return new Response(null,{status:204});
 }
 if(path==='token'&&revoked.has(body.refresh_token))return Response.json({},{status:400});
 if(path==='token'){const user=sessions.get(body.refresh_token);return user?Response.json({user,access_token:body.refresh_token,refresh_token:body.refresh_token,expires_in:3600}):Response.json({},{status:400});}
 throw Error('Unexpected Auth request '+path);
};
const assets=await clientAssets(),server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,env.APP_ORIGIN);
 if(url.pathname.startsWith('/api/')){let raw='';for await(const chunk of req)raw+=chunk;const response=await handleAccountAPI(new Request(url,{method:req.method,headers:req.headers,...(raw?{body:raw}:{})}),env,{auth:new AccountAuth(env,authFetch),store});res.writeHead(response.status,{...Object.fromEntries(response.headers),'set-cookie':response.headers.getSetCookie()});res.end(await response.text());return;}
 const asset=assets[url.pathname];res.writeHead(asset?200:404,{'content-type':asset?.type||'text/plain'});res.end(asset?.body||'Not found');
}catch(error){errors.push(error.message);res.writeHead(500);res.end('Test server error');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;env={APP_ORIGIN:origin,SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'sb_secret_test',SIGNUP_MODE:'public'};
const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT)),browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'msedge'});
try{
 await mkdir('build/design-review',{recursive:true});
 const makePage=async(width=1400)=>{const page=await browser.newPage({viewport:{width,height:950}});page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.clock.install();return page;};
 const ready=page=>page.getByText('Enter your email to sign in, or choose Create account.',{exact:true}).waitFor();
 const send=async(page,email)=>{await page.locator('#account-email').fill(email);await page.locator('#account-send').click();await page.locator('#account-code').waitFor({state:'visible'});};
 const verify=async(page,code='123456')=>{await page.locator('#account-code').fill(code);await page.locator('#account-verify').click();};
 const signout=async page=>{await page.locator('.account-menu > summary').click();await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.locator('#home-signin').click();await ready(page);};
 const noOverflow=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The authentication gate must fit the viewport.');
 const focusedWithError=async(field,errorId)=>{
  assert(await field.evaluate((el,id)=>{
   const error=document.getElementById(id),bounds=error.getBoundingClientRect();
   return el===document.activeElement&&el.getAttribute('aria-describedby').split(' ').includes(id)&&
    !!error.textContent&&bounds.top>=0&&bounds.bottom<=innerHeight;
  },errorId),'Keep failed input and its explanation together in the keyboard path.');
 };
 const chooseFromHome=async(page,choice)=>{
  await page.locator('#home-questionnaire').click();
  if(choice==='blank')await page.locator('#chooser-scratch summary').click();
  await page.locator(choice==='questionnaire'?'#chooser-continue':'#chooser-blank').click();
 };
 const pilotDialog=page=>page.locator('#questionnaire-dialog[open]').getByRole('heading',{name:'Worldview questionnaire',exact:true});
 const checkSignup=async(page,mode)=>{
  const help=page.locator('#account-signup-help');
  assert(await page.locator('#account-use-code').isHidden());
  assert(await help.isVisible());
  const text=await help.innerText();
  assert.match(text,mode==='invite'?/invitation to join/i:/anyone can join.*verifying their email/i);
  assert.doesNotMatch(text,mode==='invite'?/anyone can join/i:/invitation/i);
  assert.match(text,/first map is private.*share it.*people who join later/i);
  assert.match(await page.locator('#account-name-help').innerText(),/everyone in the beta can see this name.*email stays private/i);
  assert.equal(await page.locator('#account-name').getAttribute('aria-describedby'),'account-name-help account-signup-help');
  assert(await help.evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#account-name').getBoundingClientRect().top),'Audience guidance precedes name entry.');
  await noOverflow(page);
 };
 const signInForPilot=async email=>{
  const page=await makePage(390);
  await page.goto(origin);await chooseFromHome(page,'questionnaire');
  await page.locator('#account-intent-signin').click();await send(page,email);await verify(page);
  return page;
 };

 // No challenge or account data on the homepage. A transient outage must
 // still expose an actionable error before the account form is available.
 const entry=await makePage(390);
 let sessionCalls=0;
 await entry.route('**/api/session',route=>++sessionCalls===1?
   route.fulfill({status:503,json:{error:'Temporarily unavailable.'}}):
   route.fulfill({json:{actor:null,signup:{mode:'invite',turnstile:{siteKey:'fixture',action:'login'}}}}));
 await entry.addInitScript(()=>{
   window.turnstile={render(container,options){
     const button=document.createElement('button');
     button.textContent='Complete test challenge';button.type='button';
     button.onclick=()=>options.callback('fixture');
     container.append(button);return 1;
   }};
 });
 await entry.goto(origin);
 await entry.getByText('Temporarily unavailable.',{exact:true}).first().waitFor();
 assert.equal(await entry.locator('#home-retry').getAttribute('aria-describedby'),'home-status');
 await entry.locator('#home-retry').click();await entry.locator('#home-intro').waitFor();
 assert.equal(await entry.locator('#account-challenge button').count(),0);
 await entry.locator('#home-signin').click();
 await entry.getByText('Enter your invited email to sign in, or choose Create account.',{exact:true}).waitFor();
 assert(await entry.locator('#account-signup-help').isHidden());
 assert(await entry.locator('#account-send').isDisabled());
 await entry.locator('#account-email').fill(existing.email);
 assert(await entry.locator('#account-use-code').isDisabled());
 await entry.locator('#home-back').click();await chooseFromHome(entry,'questionnaire');
 await checkSignup(entry,'invite');
 await entry.getByRole('button',{name:'Complete test challenge'}).press('Enter');
 await entry.keyboard.press('Tab');
 assert.equal(await entry.evaluate(()=>document.activeElement.id),'account-send','The next stop after a challenge should be the action it enabled.');
 await entry.locator('#account-name').fill('   ');await entry.locator('#account-send').press('Enter');
 assert.equal(await entry.evaluate(()=>document.activeElement.id),'account-name');
 assert(await entry.locator('#account-send').isEnabled());await entry.close();

 const page=await makePage();await page.goto(origin+'/#map='+map.id+'&node=status&layout=outline');await ready(page);
 assert.equal(await page.locator('#account-name').isVisible(),false);assert.equal(await page.locator('#account-name').getAttribute('required'),null);
 await send(page,' RETURNING@example.test ');assert.deepEqual(sends.at(-1),{email:existing.email,create_user:false});
 assert.match(await page.locator('#account-code-destination').textContent(),/returning@example.test/);assert(await page.locator('#account-resend').isDisabled());assert.equal(await page.locator('#account-code').getAttribute('autocomplete'),'one-time-code');
 await verify(page,'000000');await page.getByText('This code is invalid or expired. Request another code.',{exact:true}).waitFor();assert.equal(await page.locator('#account-code').inputValue(),'000000');
 assert.equal(await page.locator('#account-code').getAttribute('aria-invalid'),'true');
 failVerify.set(existing.email,503);await verify(page);await page.getByText('Sign-in is temporarily unavailable. Please try again.',{exact:true}).waitFor();failVerify.delete(existing.email);
 assert.equal(await page.locator('#account-code').getAttribute('aria-invalid'),null);
 let releaseVerify;holdVerify.set(existing.email,new Promise(r=>{releaseVerify=r;}));const beforeVerify=verifies.length;
 await page.locator('#account-code').fill('123456');await page.locator('#account-code-form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
 await page.waitForFunction(()=>document.getElementById('account-verify').disabled);assert(await page.locator('#account-change-email').isDisabled());assert(await page.locator('#account-intent-signup').isDisabled());assert(await page.getByRole('button',{name:'Use a test account',exact:true}).isDisabled());
 assert(await page.locator('#home-back').isDisabled(),'Back is locked during verification');
 releaseVerify();holdVerify.delete(existing.email);await page.locator('#account-display').getByText('Saved display name',{exact:true}).waitFor();assert.equal(verifies.length,beforeVerify+1,'Double verification sends one request');
 await page.locator('body[data-presentation=outline]').waitFor();await page.locator('#map-heading').getByText('Returning map',{exact:true}).waitFor();assert.equal(new URL(page.url()).hash.includes('node=status'),true,'Sign-in keeps the selected node and presentation');
 await signout(page);await page.locator('#account-intent-signup').click();await page.locator('#account-name').fill('Unexpected replacement');await send(page,existing.email);await verify(page);await page.locator('#account-display').getByText('Saved display name',{exact:true}).waitFor();assert.equal((await store.snapshot()).records.filter(r=>r.kind==='map'&&r.ownerId===existing.id).length,1,'Duplicate signup reuses the private map');
 await page.reload();await page.locator('#account-display').getByText('Saved display name',{exact:true}).waitFor();

 // Recover a code after a reload. No email or code is stored by the client.
 const recovery=await makePage(320);
 await recovery.goto(origin+'/#map='+map.id+'&node=status&layout=outline');await ready(recovery);
 // A short viewport leaves room for the field and its error, even with
 // the submit controls and general status below the fold.
 await recovery.setViewportSize({width:320,height:340});
 await recovery.route('**/api/auth/code',route=>route.fulfill({status:503,json:{error:'Temporary delivery problem.'}}),{times:1});
 const emailBox=recovery.locator('#account-email');
 await emailBox.fill(existing.email);await emailBox.press('Enter');
 await recovery.getByText('Temporary delivery problem.',{exact:true}).waitFor();
 await focusedWithError(emailBox,'account-email-error');
 await recovery.keyboard.press('Tab');
 assert.equal(await recovery.evaluate(()=>document.activeElement.id),'account-send');
 await recovery.setViewportSize({width:320,height:950});
 await send(recovery,existing.email);const sentBeforeReload=sends.length;
 await recovery.reload();await ready(recovery);
 const address=recovery.locator('#account-email'),useCode=recovery.locator('#account-use-code'),code=recovery.locator('#account-code');
 assert.equal(await address.inputValue(),'');
 assert(await useCode.isDisabled());assert(await recovery.locator('#account-verify').isDisabled());
 await address.fill('bad@address');assert(await useCode.isDisabled());
 await address.fill(existing.email);await useCode.press('Enter');
 assert.equal(await recovery.evaluate(()=>document.activeElement.id),'account-code');
 assert.equal(sends.length,sentBeforeReload);
 const help=recovery.locator('#account-access-help');
 await help.locator('summary').press('Enter');
 assert.match(await help.innerText(),/spam.*expired.*Resend code.*email provider.*separate account/s);
 await noOverflow(recovery);await help.locator('summary').press('Enter');

 // Delivery and verification can have independent limits. Keep the typed code
 // through a failed resend and enforce the wait for keyboard submissions too.
 await recovery.route('**/api/auth/verify',route=>route.fulfill({status:429,json:{error:'Please wait before trying another code.',retryAfterSeconds:120}}),{times:1});
 await verify(recovery);await recovery.locator('#account-verify-wait').waitFor();
 await focusedWithError(code,'account-code-error');
 const retry=recovery.locator('#account-verify'),resend=recovery.locator('#account-resend');
 assert(await retry.isDisabled());assert(await resend.isEnabled());
 await recovery.route('**/api/auth/code',route=>route.fulfill({status:429,json:{error:'Please wait before requesting another code.',retryAfterSeconds:180}}),{times:1});
 await resend.press('Enter');await recovery.locator('#account-code-wait').waitFor();
 assert.equal(await code.inputValue(),'123456');await noOverflow(recovery);
 const beforeRetry=verifies.length;
 const destination=await recovery.locator('#account-code-destination').evaluateHandle(el=>el.firstChild);
 await recovery.clock.fastForward(61000);assert(await retry.isDisabled());assert(await resend.isDisabled());
 assert(await destination.evaluate(node=>node.isConnected),'Timer ticks keep the code field description intact.');
 await destination.dispose();
 await recovery.locator('#account-code-form').evaluate(form=>form.requestSubmit());
 await recovery.clock.fastForward(61000);assert(await retry.isEnabled());assert(await resend.isDisabled());
 assert.equal(verifies.length,beforeRetry);

 // Verification succeeded, but loading the workspace failed. Retry with the
 // new session, without spending the same code twice or losing the deep link.
 await recovery.route('**/api/workspace',route=>route.fulfill({status:503,json:{error:'Temporarily unavailable.'}}),{times:1});
 await code.press('Enter');await recovery.locator('#home-retry').waitFor();
 assert.equal(await recovery.evaluate(()=>document.activeElement.id),'home-retry');
 assert.equal(await code.inputValue(),'');await recovery.keyboard.press('Enter');
 await recovery.locator('#account-display').getByText('Saved display name',{exact:true}).waitFor();
 await recovery.locator('#map-heading').getByText('Returning map',{exact:true}).waitFor();
 assert(new URL(recovery.url()).hash.includes('node=status'));
 assert.equal(sends.length,sentBeforeReload);assert.equal(verifies.length,beforeRetry+1);
 // Two real browser cookie jars and a fictional Auth provider. Other
 // sessions might keep working until the access cookie expires.
 await recovery.locator('.account-menu > summary').click();
 await recovery.locator('#account-access').click();
 await recovery.locator('#signout-others').click();
 await recovery.locator('#account-access-status').filter({hasText:/still signed in here/}).waitFor();
 const getSession=async tab=>(await tab.context().request.get(origin+'/api/session')).json();
 assert.equal((await getSession(page)).actor.id,existing.id);
 for(const tab of [page,recovery])await tab.context().clearCookies({name:'harmonious-access'});
 assert.equal((await getSession(page)).actor,null);
 assert.equal((await page.context().request.get(origin+'/api/workspace')).status(),401);
 assert.equal((await getSession(recovery)).actor.id,existing.id);
 await recovery.reload();await recovery.locator('#map-heading').getByText('Returning map',{exact:true}).waitFor();
 await page.close();await recovery.close();

 // If a browser cannot retain the session, the workspace must stay locked.
 const blocked=await makePage(390);
 await blocked.goto(origin);await blocked.locator('#home-signin').click();await ready(blocked);
 await send(blocked,existing.email);
 await blocked.route('**/api/session',route=>route.fulfill({json:{actor:null,signup:{mode:'public'}}}),{times:1});
 await verify(blocked);await blocked.getByText(/Check that cookies are allowed/).waitFor();
 assert.equal(await blocked.locator('#account-code').inputValue(),'');
 assert.equal(await blocked.locator('#account-email').inputValue(),existing.email);
 assert.equal(await blocked.evaluate(()=>document.activeElement.id),'account-email');
 assert(await blocked.locator('body.account-locked').count());
 await blocked.close();

 const unknown=await makePage(390);await unknown.goto(origin+'/#comparison=not-visible&layout=outline');await ready(unknown);const beforeUnknown=await store.snapshot(),userCount=users.size;
 await send(unknown,'unknown@example.test');assert.match(await unknown.locator('#account-feedback').textContent(),/If this address can sign in/);assert.equal(users.size,userCount);assert.deepEqual(await store.snapshot(),beforeUnknown);assert(await unknown.locator('#account-intent-signup').isVisible());
 await verify(unknown);await unknown.getByText('This code is invalid or expired. Request another code.',{exact:true}).waitFor();await unknown.locator('#account-change-email').click();assert.equal(await unknown.locator('#account-code').inputValue(),'');
 await send(unknown,existing.email);await verify(unknown);await unknown.getByText('This comparison is unavailable to this account. Its source maps may no longer be shared.',{exact:true}).waitFor();

 const signup=await makePage(320),guestRequests=[];
 signup.on('request',request=>{
  const path=new URL(request.url()).pathname;
  if(path.startsWith('/api/'))guestRequests.push(path);
 });
 await signup.goto(origin);
 await signup.locator('#home-signin').waitFor();
 assert.equal((await signup.locator('#home-title').innerText()).split(/\s+/).join(' '),'Think together. Act together.');
 const lines=await signup.locator('.home-step:visible').evaluateAll(steps=>steps.map(step=>{
  const {top,bottom}=step.getBoundingClientRect();return {top,bottom,text:step.innerText.trim()};
 }));
 assert.deepEqual(lines.map(line=>line.text),['Map your worldview.','Exchange ideas with others.','Build consensus and act.']);
 assert(lines.every(({top},i)=>i===0||top>=lines[i-1].bottom),'Each step has its own line');
 assert.equal(await signup.locator('#home-explore').count(),0);await noOverflow(signup);
 await signup.locator('#home-how').click();await signup.getByRole('heading',{name:'How it works',exact:true}).waitFor();
 assert.equal(await signup.locator('#home-explore').count(),0);await noOverflow(signup);
 await signup.locator('#home-guide summary').nth(1).press('Enter');
 assert.match(await signup.locator('#home-guide details[open]').innerText(),/Transformative Action/);
 await signup.locator('#home-back').click();
 assert.equal(await signup.evaluate(()=>document.activeElement.id),'home-how');
 await signup.locator('#home-questionnaire').click();
 const chooser=signup.locator('dialog#questionnaire-chooser[open]');
 await chooser.getByRole('heading',{name:'Build your worldview map',exact:true}).waitFor();
 assert(await chooser.evaluate(dialog=>dialog.matches(':modal')));
 assert.equal(await signup.locator('.account-card').isVisible(),false);
 assert.equal(await signup.locator('#home-explore').count(),0);
 assert.match(await chooser.innerText(),/U\.S\. pilot/i);
 assert.equal(await chooser.locator('article').count(),1);
 assert(await chooser.locator('#chooser-blank').isHidden());
 const preview=chooser.locator('details#chooser-preview');
 await preview.locator('summary').press('Enter');
 const example=await preview.innerText();
 assert.match(example,/12 core/i);assert.match(example,/18 additional/i);
 assert.match(example,/editable idea on your private map/i);assert.match(example,/save draft/i);
 assert.match(example,/answer skipped questions even after you submit/i);
 assert.match(example,/everyone in the beta.*people who join later.*notes.*Conversations stay between map owners/i);
 assert(PILOT_ITEMS.some(item=>example.includes(item.statement)),'The preview shows an actual pilot question');
 assert.equal(await preview.locator('input,select,textarea,[contenteditable=true]').count(),0,'The example accepts no answers');
 await noOverflow(signup);
 assert(await chooser.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth),'The expanded preview fits the 320px dialog');
 const largeText=await signup.addStyleTag({content:'html{font-size:200% !important}'});
 assert(await chooser.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth),'The heading and Close control fit with a doubled root font.');
 await largeText.evaluate(style=>style.remove());
 await signup.keyboard.press('Escape');await chooser.waitFor({state:'hidden'});
 assert.equal(await signup.evaluate(()=>document.activeElement.id),'home-questionnaire');
 await signup.locator('#home-questionnaire').click();
 await chooser.locator('#chooser-scratch summary').click();
 assert.match(await chooser.locator('#chooser-warning').innerText(),/won’t.*Compass.*automatically/i);
 assert.equal(await chooser.locator('#chooser-blank').getAttribute('aria-describedby'),'chooser-warning');
 await chooser.locator('#chooser-blank').click();
 assert.equal(await signup.locator('#account-title').innerText(),'Start from scratch');
 await checkSignup(signup,'public');
 assert.equal(await signup.locator('#account-intent-signup').getAttribute('aria-pressed'),'true');
 await signup.locator('#home-back').click();await chooseFromHome(signup,'questionnaire');
 assert.equal(await signup.locator('#account-intent-signup').getAttribute('aria-pressed'),'true');await noOverflow(signup);
 assert.deepEqual(guestRequests,['/api/session'],'Choosing or previewing a questionnaire must not load account data');
 await signup.locator('#account-name').fill('Abandoned name');await signup.locator('#account-email').fill('abandoned@example.test');
 await signup.getByRole('button',{name:'Use a test account',exact:true}).click();
 assert(await signup.locator('#account-access-help').isHidden());
 assert(await signup.locator('#account-use-code').isHidden());
 assert(await signup.locator('#account-signup-help').isHidden());
 await signup.locator('#test-username').fill('discarded');await signup.locator('#test-password').fill('discarded');
 await signup.locator('#home-back').click();
 for(const id of ['account-name','account-email','test-username','test-password'])assert.equal(await signup.locator('#'+id).inputValue(),'');
 await signup.locator('#home-signin').click();await ready(signup);
 await signup.locator('#account-intent-signup').click();await signup.locator('#account-name').fill('Pending participant');await send(signup,pending.email);assert.deepEqual(sends.at(-1),{email:pending.email,create_user:true,data:{display_name:'Pending participant'}});
 await signup.locator('#account-code').fill('456789');await signup.clock.fastForward(61000);await signup.locator('#account-resend').waitFor({state:'visible'});assert.equal(await signup.locator('#account-resend').isDisabled(),false);
 // Even if hidden fields change, resend and verification use the frozen attempt.
 await signup.locator('#account-email').evaluate(input=>{input.value='wrong@example.test';});await signup.locator('#account-name').evaluate(input=>{input.value='Wrong name';});await signup.locator('#account-resend').click();await signup.getByText('If this address can sign in, a code will arrive shortly.',{exact:true}).waitFor();assert.deepEqual(sends.at(-1),{email:pending.email,create_user:true,data:{display_name:'Pending participant'}});assert.equal(await signup.locator('#account-code').inputValue(),'');
 await noOverflow(signup);await signup.evaluate(()=>document.documentElement.style.fontSize='20px');await noOverflow(signup);await signup.screenshot({path:'build/design-review/auth-code-320.png'});
 await verify(signup);await signup.locator('#account-display').getByText('Pending participant',{exact:true}).waitFor();assert.equal((await store.snapshot()).records.filter(r=>r.kind==='map'&&r.ownerId===pending.id).length,1);

 await signup.locator('#library-workspace').waitFor();
 assert.equal(await signup.locator('#account-email').inputValue(),'');
 assert(await signup.locator('.account-card').evaluate(card=>card.hidden),'Account changes cannot redisplay the last sign-in form');
 assert.equal(await signup.locator('#questionnaire-dialog').isVisible(),false,'Back clears the previous questionnaire request');
 await signup.locator('#activity-open').waitFor();
 assert(await signup.evaluate(()=>{
   const boxes=['.brand','#activity-open','.account-menu summary'].map(selector=>document.querySelector(selector).getBoundingClientRect());
   return boxes.every((box,i)=>box.width>=44&&box.left>=0&&box.right<=innerWidth&&(!i||box.left>=boxes[i-1].right&&box.top<boxes[i-1].bottom));
 }),'The signed-in header should fit on one line at 320px');
 await signup.locator('#library-create #home-explore').click();await signup.locator('#discovery-list[aria-pressed=true]').waitFor();

 const race=await makePage(390);await race.goto(origin);await race.locator('#home-signin').click();await ready(race);let releaseSend;holdSend.set('slow@example.test',new Promise(r=>{releaseSend=r;}));await race.locator('#account-email').fill('slow@example.test');const beforeSends=sends.length;
 await race.locator('#account-email-form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await race.locator('#account-intent-signup').click();releaseSend();holdSend.delete('slow@example.test');await race.waitForFunction(()=>!document.getElementById('account-email').disabled);assert.equal(sends.length,beforeSends+1);assert.equal(await race.locator('#account-code-form').isVisible(),false,'A stale send cannot reopen the code stage after intent changed');assert(await race.locator('#account-name').isVisible());
 await race.locator('#account-name').fill('New participant');failSend.set('new@example.test',429);await race.locator('#account-email').fill('new@example.test');await race.locator('#account-send').click();await race.getByText('Please wait before requesting another code.',{exact:true}).waitFor();assert(await race.locator('#account-send').isDisabled());assert.equal(await race.locator('#account-name').inputValue(),'New participant');
 await race.clock.fastForward(61000);failSend.set('new@example.test',503);await race.locator('#account-send').click();await race.getByText('The sign-in email could not be sent. Please try again later.',{exact:true}).waitFor();assert.equal(await race.locator('#account-send').isDisabled(),false);failSend.delete('new@example.test');await race.locator('#account-send').click();await race.locator('#account-code').waitFor({state:'visible'});
 await race.locator('#account-change-email').click();assert.equal(await race.locator('#account-name').inputValue(),'New participant');assert.equal(await race.locator('#account-code').inputValue(),'');await race.getByRole('button',{name:'Use a test account',exact:true}).click();await race.locator('#test-password').fill('discard-me');await race.getByRole('button',{name:'Use email sign-in',exact:true}).click();assert.equal(await race.locator('#test-password').inputValue(),'');assert(await race.locator('#account-name').isVisible());
 await race.locator('#account-intent-signin').click();await noOverflow(race);await race.screenshot({path:'build/design-review/auth-signin-390.png'});await race.locator('#account-intent-signup').click();await noOverflow(race);await race.screenshot({path:'build/design-review/auth-signup-390.png'});
 const pendingCount=users.size;assert(users.has('new@example.test'));assert.equal((await store.snapshot()).records.some(r=>r.kind==='profile'&&r.id===users.get('new@example.test').id),false,'Sending a signup email does not open a profile before verification');
 await race.clock.fastForward(61000);await send(race,'new@example.test');await verify(race);await race.locator('#account-display').getByText('New participant',{exact:true}).waitFor();assert.equal(users.size,pendingCount);assert.equal((await store.snapshot()).records.filter(r=>r.kind==='map'&&r.ownerId===users.get('new@example.test').id).length,1);
 // Exercise both starting choices through real account initialization, including
 // switching to sign-in for a participant whose map already contains ideas.
 let node;
 await edit(store,existing,w=>{node=addNode(w,existing,'An idea I already wrote');});
 const ownedMaps=async actor=>(await store.snapshot()).records.filter(r=>r.kind==='map'&&r.ownerId===actor.id);
 const originalMaps=await ownedMaps(existing);
 for(const choice of ['questionnaire','blank']){
  const starter=await makePage(390),email=choice+'@example.test';
  await starter.goto(origin);
  if(choice==='questionnaire'){
   // Discarding a temporary draft must leave a clean start for registration
   // in this same tab, with no request to keep the guest map.
   await starter.locator('#home-questionnaire').click();
   await starter.locator('#chooser-guest').click();
   await starter.locator('#questionnaire-rating-1').selectOption('5');
   await starter.locator('#questionnaire-important-1').check();
   await starter.locator('#questionnaire-save-draft').click();
   await starter.locator('#map-questionnaire').click();
   await starter.locator('#questionnaire-dismiss').click();
   await starter.locator('#guest-exit-dialog').getByRole('button',{name:'Discard and go home',exact:true}).click();
   await starter.locator('#home-questionnaire:focus').waitFor();
  }
  await chooseFromHome(starter,choice);
  assert.equal(await starter.locator('#account-intent-signup').getAttribute('aria-pressed'),'true');
  await starter.locator('#account-name').fill('Starter');await send(starter,email);await verify(starter);
  await starter.locator('#editor-main').waitFor();
  if(choice==='questionnaire'){
   await pilotDialog(starter).waitFor();
   assert.equal(await starter.locator('#questionnaire-rating-1').inputValue(),'');
   assert.equal(await starter.locator('#questionnaire-important-1').isChecked(),false);
   assert.equal(await starter.locator('#guest-tools,#guest-confirm').count(),0);
   await starter.locator('#questionnaire-dialog').getByRole('button',{name:'Close',exact:true}).click();
  }
  assert.equal(await starter.locator('#questionnaire-dialog').isVisible(),false);
  const actor=users.get(email),maps=await ownedMaps(actor);assert.equal(maps.length,1);
  assert.equal(new URLSearchParams(new URL(starter.url()).hash.slice(1)).get('map'),maps[0].id);
  assert.equal(maps[0].value.visibility,'private');assert.equal(maps[0].revision,1);assert.equal(maps[0].value.questionnaire,undefined);
  await starter.evaluate(()=>history.replaceState(null,'','/'));await starter.reload();
  await starter.locator('#library-workspace').waitFor();await starter.locator('#home-explore').waitFor();
  assert.deepEqual(await ownedMaps(actor),maps,'A fresh visit opens the library without saving or duplicating the starter');
  const shortcut=starter.locator('#library-questionnaire'),memberChooser=starter.locator('#questionnaire-chooser[open]');
  await shortcut.click();await memberChooser.getByRole('heading',{name:'Choose a questionnaire',exact:true}).waitFor();
  await memberChooser.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal(await starter.evaluate(()=>document.activeElement.id),'library-questionnaire');
  await shortcut.click();
  if(choice==='blank')await memberChooser.locator('#chooser-scratch summary').click();
  await memberChooser.locator(choice==='questionnaire'?'#chooser-continue':'#chooser-blank').click();
  await starter.locator('#editor-main').waitFor();
  assert.equal(new URLSearchParams(new URL(starter.url()).hash.slice(1)).get('map'),maps[0].id);
  if(choice==='questionnaire')await pilotDialog(starter).waitFor();
  else assert.equal(await starter.locator('#questionnaire-dialog').isVisible(),false);
  assert.deepEqual(await ownedMaps(actor),maps,'Both library choices reuse the starter without writing');
  if(choice==='questionnaire'){
   await starter.locator('#questionnaire-rating-1').selectOption('4');
   await starter.locator('#questionnaire-save-draft').click();await starter.locator('#questionnaire-dialog').waitFor({state:'hidden'});
   const draft=await ownedMaps(actor);
   assert.equal(draft.length,1);assert.equal(draft[0].id,maps[0].id);assert.equal(draft[0].value.questionnaire.status,'draft');
   const resume=await signInForPilot(email);
   await pilotDialog(resume).waitFor();
   assert.equal(await resume.locator('#questionnaire-rating-1').inputValue(),'4');
   assert.equal(new URLSearchParams(new URL(resume.url()).hash.slice(1)).get('map'),draft[0].id);
   assert.deepEqual(await ownedMaps(actor),draft,'Resuming the only draft neither overwrites it nor creates a second map');
   await resume.close();

   // Distinct saved answers make it possible to detect opening the wrong draft.
   const second=initialAccountChanges({id:actor.id,name:'Starter'})[1];
   second.value.name='A second perspective';
   saveQuestionnaireDraft(startQuestionnaire(second.value),{1:{rating:2,note:''},13:{rating:null,note:'A private note'}});
   await saveAccountChanges(store,actor.id,[second]);
   const drafts=await ownedMaps(actor);assert.equal(drafts.length,2);
   const multiple=await signInForPilot(email),picker=multiple.locator('#questionnaire-drafts[open]');
   await picker.getByRole('button',{name:draft[0].value.name,exact:true}).waitFor();
   assert.match(await picker.getByRole('button',{name:second.value.name,exact:true}).innerText(),/2 answers · Updated/);
   assert.equal((await picker.innerText()).includes('A private note'),false);
   assert(await picker.getByRole('button',{name:'Start on a new map',exact:true}).isVisible());
   assert.equal(await multiple.locator('#questionnaire-dialog').isVisible(),false);
   await picker.getByRole('button',{name:second.value.name,exact:true}).click();await pilotDialog(multiple).waitFor();
   assert.equal(await multiple.locator('#questionnaire-rating-1').inputValue(),'2');
   assert.equal(new URLSearchParams(new URL(multiple.url()).hash.slice(1)).get('map'),second.id);
   assert.deepEqual(await ownedMaps(actor),drafts,'Choosing a draft leaves both maps untouched');
   await multiple.close();
  }
  await starter.close();

  const returning=await makePage();
  await returning.goto(origin);await chooseFromHome(returning,choice);
  await checkSignup(returning,'public');
  await returning.locator('#account-intent-signin').click();await send(returning,existing.email);await verify(returning);
  await returning.locator('#map-dialog[open]').waitFor();
  assert.equal(await returning.locator('#map-start-input').inputValue(),choice==='questionnaire'?'questionnaire':'');
  await returning.locator('#close-map-dialog').click();
  assert.deepEqual(await ownedMaps(existing),originalMaps,'Cancelling leaves existing ideas intact and creates no map');
  await returning.close();
 }
 // A shared link must first authenticate the reader, then restore the selected node.
 await edit(store,existing,w=>{w.maps.find(m=>m.id===map.id).visibility='shared';});
 const reader=await makePage(390);
 await reader.goto(origin+'/#'+new URLSearchParams({source:map.id,node:node.id,layout:'outline'}));await ready(reader);
 assert.equal(await reader.getByText(node.title,{exact:true}).count(),0);
 await reader.locator('#home-back').click();await reader.locator('#home-questionnaire').click();
 assert.equal(await reader.locator('#chooser-guest,#chooser-guest-blank').count(),0,'Guest entry must preserve a shared link destination');
 await reader.locator('#chooser-scratch summary').click();await reader.locator('#chooser-blank').click();
 await reader.locator('#account-intent-signin').click();
 await send(reader,pending.email);await verify(reader);
 await reader.locator('#outline-source').waitFor();
 assert((await reader.locator('#reference-detail').innerText()).includes(node.title));
 assert.deepEqual(errors,[]);console.log('Authentication browser: signed-out home, pilot preview, starter choices, draft selection and resumption, authenticated discovery, email-only sign-in, explicit signup, canonical names, immutable resend/verify, interrupted codes, throttling, session retries, stale sends, duplicate submissions, test-flow switching, destination restoration, unknown-account protection and mobile layouts passed.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
