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
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {LOCAL_VERSION} from '../dist/questionnaire-catalog.mjs';
import {questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';
import {alice,bob,memoryStore,seedActor,view} from './accounts.test.mjs';

// Intercept the entire visit, including account creation. No request can reach
// a real identity provider or workspace. Only the verified fixture gets an actor.
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const assets=await clientAssets(),origin='https://harmonious.example';
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'fixture-public',SUPABASE_SECRET_KEY:'fixture-server',SIGNUP_MODE:'public'};
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const email='alice@example.test',note='GuestNote417',blank='GuestIdea835';
async function journey(width){
  const store=memoryStore(),phone=width<700,errors=[],requests=[];
  await seedActor(store,bob);
  const before=await store.snapshot();
  let actor=null,requested=false,confirmed=false,interrupt=phone;
  const auth={
    async requestCode(input){
      assert.deepEqual(input,{intent:'signup',name:alice.name,email});
      requested=true;
      return {message:'Use the fictional code.'};
    },
    async verifyCode(input){
      assert(requested);
      assert.deepEqual(input,{email,code:'123456'});
      actor=alice;
      return {cookies:[]};
    },
    async identify(){return {actor,cookies:[]};}
  };
  const page=await browser.newPage({viewport:{width,height:844},isMobile:phone,hasTouch:phone,reducedMotion:'reduce',serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==origin){errors.push('Unexpected external request');return route.abort();}
    const body=req.postData()||'';
    if([req.url(),JSON.stringify(req.headers()),body].some(text=>text.includes(blank)||(!confirmed&&text.includes(note))))
      errors.push('Guest text left the page before consent');
    if(!path.startsWith('/api/')){
      const asset=assets[path];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    requests.push([req.method(),path]);
    if(actor&&interrupt&&path==='/api/workspace'&&req.method()==='GET'){
      interrupt=false;
      return route.fulfill({status:503,json:{error:'Temporarily unavailable.'}});
    }
    const incoming=new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()});
    const response=await handleAccountAPI(incoming,env,{store,auth});
    if(!response.ok)errors.push([path,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  const byId=id=>page.locator('#'+id);
  const click=id=>byId(id).click();
  const localState=()=>page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie,location.href,history.state]));
  await page.goto(origin+'/');
  await byId('home-questionnaire').waitFor();
  const initialState=await localState();
  const checkLocal=async visits=>{
    assert.deepEqual(requests,Array.from({length:visits},()=>['GET','/api/session']),'Guest mode must never read or save account data');
    assert.deepEqual(await store.snapshot(),before);
    assert.deepEqual(errors,[]);
    assert.equal(await localState(),initialState,'Guest content and map IDs must stay out of URLs and browser storage');
  };
  await click('home-questionnaire');
  await byId('chooser-scratch').locator('summary').click();
  await click('chooser-guest-blank');
  await byId('editor-main').waitFor();
  assert(await byId('questionnaire-dialog').isHidden());
  if(phone)await page.locator('#outline-map [data-outline-node=status] [data-outline-action=add]').tap();
  else await page.getByRole('button',{name:'Add a child to “Status Quo”'}).click();
  await byId('child-title').fill(blank);
  await click('child-submit');
  await page.locator('#node-face-editor .node-face-done').click();
  await byId(phone?'outline-map':'cards').getByText(blank,{exact:true}).first().waitFor();
  if(phone){
    await byId('outline-map').locator('[data-outline-node]').filter({hasText:blank}).locator('[data-outline-action=select]').tap();
  }else{
    await byId('cards').locator('.node-main').filter({hasText:blank}).press('Enter');
    await page.getByRole('button',{name:'Focus this branch',exact:true}).click();
    await page.locator('#viewport .topic-focus-reset').waitFor();
  }
  await checkLocal(1);

  // The user explicitly accepts losing their temporary work on reload.
  const leave=dialog=>dialog.accept();
  page.on('dialog',leave);
  await page.reload();
  page.off('dialog',leave);
  await byId('home-questionnaire').waitFor();
  assert(await byId('editor-main').isHidden());

  // A map-only draft can be paused and resumed locally. Clearing it must
  // also forget its importance choices and leave no guest workspace to load.
  await click('home-questionnaire');
  await byId('chooser-version').selectOption(LOCAL_VERSION);
  await click('chooser-guest');
  assert.equal(await byId('questionnaire-heading').innerText(),'Local participation');
  assert.equal(await byId('questionnaire-dismiss').innerText(),'Back to home');
  assert(await byId('editor-main').isHidden());
  await byId('questionnaire-rating-4').selectOption('1');
  await byId('questionnaire-important-4').check();
  await click('questionnaire-save-draft');
  await page.locator('#map-questionnaire:focus').waitFor();
  assert(await page.locator('.presentation-switch').isHidden());
  await click('map-questionnaire');
  assert.equal(await byId('questionnaire-heading').innerText(),'Local participation');
  assert.equal(await byId('questionnaire-rating-4').inputValue(),'1');
  assert(await byId('questionnaire-important-4').isChecked());
  await click('questionnaire-submit');
  await byId('questionnaire-view-map').waitFor();
  assert(await byId('editor-main').isHidden());
  assert.equal(await page.locator('#questionnaire-dialog .compass-point').count(),0);
  await click('questionnaire-view-map');
  await byId('editor-main').waitFor();
  await checkLocal(2);
  page.once('dialog',dialog=>dialog.dismiss());
  await click('guest-clear');
  await byId('editor-main').waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await click('guest-clear');
  await byId('home-questionnaire').waitFor();
  await checkLocal(3);
  await click('home-questionnaire');
  await click('chooser-guest');
  assert.equal(await byId('questionnaire-rating-4').inputValue(),'');
  const priority=page.getByRole('checkbox',{name:'Priority issue for question 4 · Transformative Action',exact:true});
  assert.equal(await priority.evaluate(check=>check.labels[0].innerText.trim()),'Priority issue');
  assert(!(await priority.isChecked()));
  await priority.check();
  for(const [id,rating] of [[4,5],[5,2],[6,4],[9,3]])await byId('questionnaire-rating-'+id).selectOption(String(rating));
  await page.locator('fieldset').filter({has:byId('questionnaire-rating-4')}).locator('summary').click();
  await byId('questionnaire-note-4').fill(note);
  await click('questionnaire-submit');
  const results=byId('questionnaire-dialog');
  await results.getByText('Economic -5 (2/3) · Social -5 (2/3)',{exact:true}).waitFor();
  const examples=results.locator('.people-to-think-with');
  await examples.locator('.thinking-self').waitFor();
  assert.match(await examples.innerText(),/fictional/i);
  assert.match(await examples.locator('.thinking-contrast').innerText(),/Important to you/);
  assert.equal(await examples.locator('.thinking-open').count(),0);
  assert.equal(await byId('questionnaire-share').count(),0);
  assert(await results.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Results should fit the screen');
  await click('questionnaire-view-map');
  await click('guest-export-button');
  await byId('guest-export').waitFor();
  assert(!(await byId('guest-export').innerText()).includes(note));
  await byId('guest-export-notes').check();
  const preview=await byId('guest-export').innerText();
  assert(preview.includes(note)&&!preview.includes(blank));
  await click('guest-export-close');
  await checkLocal(3);

  await click('guest-save');
  await byId('account-name').waitFor();
  await click('home-back');
  await byId('editor-main').waitFor();
  await checkLocal(3);
  await click('guest-save');
  await byId('account-name').fill(alice.name);
  await byId('account-email').fill(email);
  await click('account-send');
  await byId('account-code').fill('123456');
  await click('account-verify');
  if(phone){
    await click('home-export');
    await byId('guest-export-notes').check();
    assert((await byId('guest-export').innerText()).includes(note));
    await click('guest-export-close');
    await click('home-retry');
  }
  await byId('guest-confirm-save').waitFor();
  assert.equal(requests.filter(([,path])=>path==='/api/auth/verify').length,1);
  assert.equal(actor,alice);
  assert((await byId('guest-destination').innerText()).includes(alice.name));
  assert(!requests.some(([method])=>method==='PUT'),'Verifying an email is not consent to upload a map');
  assert(!JSON.stringify(await store.snapshot()).includes(note));
  assert.deepEqual(errors,[]);

  confirmed=true;
  await click('guest-confirm-save');
  await byId('guest-confirm-save').waitFor({state:'hidden'});
  await byId('guest-save').waitFor({state:'hidden'});
  await byId('editor-main').waitFor();
  const saved=(await view(store,alice)).workspace.maps.filter(map=>map.questionnaire);
  assert.equal(saved.length,1);
  assert.equal(saved[0].ownerId,alice.id);
  assert.equal(saved[0].visibility,'private');
  assert.equal(saved[0].questionnaire.status,'submitted');
  const answers=questionnaireAnswers(saved[0]);
  assert.equal(answers[4].note,note);
  const score=scoreQuestionnaire(answers,saved[0].questionnaire.version);
  assert.deepEqual([score.x,score.y],[-5,-5]);
  assert(!JSON.stringify(await store.snapshot()).includes(blank));
  assert(!(await view(store,bob)).workspace.maps.some(map=>map.id===saved[0].id));
  assert.deepEqual(errors,[]);
  await page.close();
}
try{
  for(const width of [390,1366])await journey(width);
  console.log('Guest editing, reload, local scoring, suggestions, export, cancellation and confirmed private transfer passed on phone and desktop.');
}finally{await browser.close();}
