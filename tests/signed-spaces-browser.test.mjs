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
import {provisionSQL} from '../scripts/fictional-spaces/provision.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {testSpaces} from '../worker/test-spaces.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';

// Use the production provisioning SQL, Worker and scoped database reads.
// Only the identity provider and the network are simulated.
const {db,store,env,third:operator,outsider,auth}=await membershipFixture();
delete env.COMMUNITY_MAPS;
delete env.COMMUNITY_CREATOR_IDS;
delete env.COMMUNITY_INVITE_KEY;
env.MODERATION_ADMIN_ID=env.TEST_ACCOUNT_ADMIN_ID=operator.id;
const [civic,oak]=testSpaces,personal={id:'',name:'Harmonious'};
const assets=await clientAssets(),errors=[],views=new WeakMap();
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const menu=p=>p.locator('.account-menu > summary');
const picker=p=>p.locator('#workspace-space');
const form=p=>p.locator('#questionnaire-dialog');
const note='What survey would tell us about access to care?';

async function visit(width,person){
  const phone=width<600;
  const p=await browser.newPage({viewport:{width,height:phone?844:930},isMobile:phone,hasTouch:phone,reducedMotion:'reduce'});
  p.setDefaultTimeout(18000);
  p.on('pageerror',err=>errors.push(err.message));
  let signedIn=false;
  const simulated={
    ...auth(person),
    identify:async()=>({actor:signedIn?person:null,cookies:[]}),
    requestCode:async({email})=>{
      assert.equal(email,person.email);return {message:'Enter the test code.'};
    },
    verifyCode:async({email,code})=>{
      assert.equal(email,person.email);assert.equal(code,'123456');
      signedIn=true;return {cookies:[]};
    },
    logout:async()=>{signedIn=false;return [];},
  };
  await p.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const file=assets[url.pathname];
      return file?route.fulfill({body:file.body,contentType:file.type}):route.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
      env,{auth:simulated,store});
    const data=await response.json();
    if(!response.ok)errors.push([url.pathname,response.status,data.error]);
    if(req.method()==='GET'&&url.pathname.endsWith('/workspace'))views.set(p,{path:url.pathname,...data});
    await route.fulfill({status:response.status,json:data});
  });
  await p.goto(env.APP_ORIGIN);
  await p.locator('#home-signin').click();
  await p.locator('#account-email').fill(person.email);
  await p.locator('#account-send').click();
  await p.locator('#account-code').fill('123456');
  await p.locator('#account-verify').click();
  await p.locator('#library-workspace').waitFor();
  return p;
}
async function ready(p,space=personal){
  await p.locator('#library-workspace').waitFor();
  await picker(p).waitFor();
  assert.equal(await picker(p).inputValue(),space.id);
  assert.deepEqual((await picker(p).locator('option').allTextContents()).sort(),[personal.name,civic.name,oak.name].sort());
  assert.equal(await p.locator('#account-communities,#community-questionnaire-settings,#demo-person').count(),0);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const view=views.get(p);
  assert.equal(view.path,space.id?'/api/communities/'+space.id+'/workspace':'/api/workspace');
  if(space.id){
    assert.notEqual(view.actor.id,operator.id);
    assert.match(await p.locator('#space-help').innerText(),/fictional/i);
    assert.equal(view.workspace.maps.filter(m=>m.ownerId!==view.actor.id).length,24);
    assert.deepEqual(view.workspace.participants.filter(person=>person.id===view.actor.id).map(person=>person.name),[operator.name]);
  }else assert.equal(view.actor.id,operator.id);
  return view.workspace;
}
async function move(p,space){
  const loaded=p.waitForEvent('load');
  await picker(p).selectOption(space.id);
  await loaded;
  return ready(p,space);
}
async function start(p,name){
  await p.locator('#library-questionnaire').click();
  await p.locator('#community-map-name').fill(name);
  await p.locator('#community-map-save').click();
  await p.locator('#questionnaire-rating-3').selectOption('5');
}
try{
  await db.exec('reset role');
  await db.exec(provisionSQL(operator.id));
  await db.exec('set role service_role');
  const p=await visit(390,operator);
  const original=await ready(p);
  await menu(p).click();
  assert(await p.locator('#member-safety').isVisible());
  assert(!await p.locator('#open-practice').isVisible());
  await p.keyboard.press('Escape');

  const forum=await move(p,civic);
  assert.equal(await p.locator('#discover-mode').getAttribute('aria-current'),'page');
  assert.equal(await p.locator('.library-heading h1').innerText(),'Map Library');
  assert.match(await p.locator('.library-heading').innerText(),/24 fictional maps in Civic Forum/);
  assert(!await p.locator('#library-search').isVisible());
  assert(forum.participants.some(person=>person.name==='Elena Park'));
  assert(!JSON.stringify(forum).includes('Maya Chen'));
  await menu(p).click();
  assert(!await p.locator('#member-safety').isVisible());
  await p.keyboard.press('Escape');
  await button(p,'Explore maps').click();
  await p.locator('#discovery-compass').click();
  await p.locator('.compass-discovery .compass-point').first().waitFor();
  assert.equal(await p.locator('.compass-map-choice').count(),24);
  await button(p,'My maps').click();
  assert.equal(await p.locator('#individual-mode').getAttribute('aria-current'),'page');
  assert.equal(await p.locator('.library-heading h1').innerText(),'My maps');
  await start(p,'Health care coverage');
  await p.locator('#questionnaire-important-3').check();
  await p.locator('#questionnaire-submit').click();
  await form(p).locator('.thinking-contrast').filter({hasText:'Important to you'}).waitFor();
  await p.locator('#questionnaire-dismiss').click();
  await p.locator('#discover-mode').click();
  await p.locator('#library-people').click();
  const feed=p.locator('#people-feed[open]');
  await feed.locator('article').nth(2).waitFor();
  assert.match(await feed.innerText(),/Civic Forum/);
  assert(!await feed.evaluate(el=>el.scrollWidth>el.clientWidth+1));
  const mapId=await feed.locator('select').inputValue();
  await feed.locator('.thinking-open').first().click();
  const source=p.locator('#reference-detail');
  await button(source,'Ask about two views').waitFor();
  await button(source,'Request a source').click();
  await p.locator('#compare-map-a').selectOption(mapId);
  await p.locator('#start-comparison').click();
  const panel=p.locator('.discussion-popover');
  await panel.locator('#interaction-comment').fill(note);
  assert.match(await panel.innerText(),/fictional and can’t reply/);
  await button(panel,'Save for myself').click();
  await button(panel,'Edit').waitFor();
  await p.keyboard.press('Escape');
  const street=await move(p,oak);
  assert(street.participants.some(person=>person.name==='Maya Chen'));
  assert(!/Elena Park|Health care coverage/.test(JSON.stringify(street)));
  assert(!await p.locator('#library-people').isVisible());
  await start(p,'Our neighborhood');
  await p.locator('#questionnaire-save-draft').click();
  await form(p).waitFor({state:'hidden'});
  await menu(p).click();
  await p.locator('#account-signout').click();
  await p.locator('#home-signin').waitFor();
  await p.close();

  // The same real account on a new device gets its own private work back,
  // even though the browser has no sessionStorage from the first visit.
  const fresh=await visit(1366,operator);
  assert.deepEqual((await ready(fresh)).maps,original.maps);
  const civicAgain=await move(fresh,civic);
  assert.equal(civicAgain.maps.find(m=>m.id===mapId)?.visibility,'private');
  assert(civicAgain.discussions.some(msg=>msg.body===note));
  assert(!JSON.stringify(civicAgain).includes('Our neighborhood'));
  await fresh.locator('#library-people').click();
  await fresh.locator('#people-feed[open] article').nth(2).waitFor();
  await fresh.keyboard.press('Escape');
  const target=fresh.locator('#library-results .library-card[data-map="'+mapId+'"]');
  await button(target,'Share…').click();
  assert.match(await fresh.locator('#community-share-effect').innerText(),/only in this test space/);
  await fresh.locator('#community-share-confirm').click();
  await button(target,'Make private').waitFor();
  await button(fresh,'Explore maps').click();
  await button(target,'View map').waitFor();
  await button(fresh,'My maps').click();
  await button(target,'Make private').click();
  await button(target,'Share…').waitFor();
  const oakAgain=await move(fresh,oak);
  const draft=oakAgain.maps.find(m=>m.name==='Our neighborhood');
  assert.equal(draft?.questionnaire.status,'draft');
  assert.equal(draft.questionnaire.answers[3].rating,5);
  assert(!JSON.stringify(oakAgain).includes(note));
  assert.deepEqual((await move(fresh,personal)).maps,original.maps);
  const other=await visit(390,outsider);
  assert.equal(await picker(other).count(),0);
  await menu(other).click();
  assert(await other.locator('#open-practice').isVisible());
  assert(!/Elena Park|Maya Chen|Our neighborhood|Health care coverage/.test(JSON.stringify(views.get(other))));
  assert.deepEqual(errors,[]);
  console.log('Signed-in spaces passed on phone and desktop with private maps, comparisons, suggestions, Compass, sharing, saved drafts and a fresh session.');
}catch(error){
  console.error('Signed-in test space errors',errors);
  throw error;
}finally{
  await browser.close();
  await db.close();
}
