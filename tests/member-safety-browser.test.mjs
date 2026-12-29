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
import {fixture,alice,bob,outsider} from './facilitation-fixture.mjs';
import {addNode} from './accounts.test.mjs';
import {handleAccountAPI,saveAccountChanges,startAccountComparison} from '../worker/account-api.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
const {db,env,store,changes,auth}=await fixture();
env.MODERATION_ADMIN_ID=env.REPORT_ADMIN_ID=env.TEST_ACCOUNT_ADMIN_ID=outsider.id;
const assets=await clientAssets(),errors=[],calls=[];
const claim='Keep the study room open later',question='Which closing time do you mean?';
const other='A separate question about weekend shifts',note='Only the reviewer should see this note.';
const save=async(actor,edit)=>saveAccountChanges(store,actor.id,await changes(actor,edit));
async function publish(actor,title){
  let target;
  await save(actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.name=actor.name+' library plan';map.visibility='shared';
    const node=addNode(ws,actor,title);
    Object.assign(node,{parent:'status',kind:'position',summary:'',details:'',confidence:null});
    target={type:'node',mapId:map.id,nodeId:node.id};
  });
  return target;
}
const route=params=>env.APP_ORIGIN+'/#'+new URLSearchParams(params);
const dialog=page=>page.locator('#member-safety-dialog');
const menu=page=>page.locator('.account-menu > summary');
async function enter(page,opener){
  await opener.waitFor();await opener.press('Enter');
  const modal=dialog(page);
  await modal.waitFor();
  assert(await modal.evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)));
  assert(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth));
}
async function preview(page,note=''){
  await page.locator('#safety-report').click();
  await page.locator('#safety-reason').selectOption({index:1});
  if(note)await page.locator('#safety-note').fill(note);
  await page.locator('#safety-preview').click();
  const evidence=page.locator('#safety-evidence');
  await evidence.waitFor();
  assert(await dialog(page).evaluate(el=>el.scrollWidth<=el.clientWidth));
  return evidence.innerText();
}
async function settings(page){
  await menu(page).click();
  await enter(page,page.locator('#member-safety'));
  await page.locator('#member-safety-dialog:not([aria-busy])').waitFor();
}
async function escape(page,opener){
  await page.keyboard.press('Escape');await dialog(page).waitFor({state:'hidden'});
  assert(await opener.evaluate(el=>el===document.activeElement));
}
async function enlargeSafetyDialog(page){
  await page.setViewportSize({width:320,height:430});
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  // Wait for ResizeObserver to unpin the enlarged header before Chromium
  // computes the scroll position for the first keyboard navigation.
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#member-safety-dialog header')).position==='static');
}
// A button can have focus and still be hidden behind a pinned heading.
async function tabTo(page,selector,reverse=false){
  await page.keyboard.press(reverse?'Shift+Tab':'Tab');
  const visible=await page.locator(selector).evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return el===document.activeElement&&el.contains(document.elementFromPoint(
      rect.x+rect.width/2,rect.y+rect.height/2));
  });
  assert(visible,'Expected unobstructed keyboard focus on '+selector);
}
async function signedIn(actor,width){
  const page=await browser.newPage({viewport:{width,height:width<600?700:860},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async requestRoute=>{
    const req=requestRoute.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return requestRoute.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?requestRoute.fulfill({body:asset.body,contentType:asset.type}):requestRoute.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth:auth(actor)});
    const body=await response.text();
    if(!response.ok)errors.push([url.pathname,response.status]);
    if(url.pathname.startsWith('/api/safety/'))calls.push(url.pathname);
    if(body.includes(note)&&!['/api/safety/preview','/api/safety/queue'].includes(url.pathname))
      errors.push('Private report escaped its preview or queue.');
    if((actor===outsider||url.pathname.startsWith('/api/safety/'))&&body.includes(other))
      errors.push('A safety response or reviewer received unrelated conversation text.');
    await requestRoute.fulfill({status:response.status,contentType:'application/json',body});
  });
  return page;
}
const count=action=>calls.filter(path=>path==='/api/safety/'+action).length;
async function visit(page,url,layout){
  await page.goto(url);
  await page.locator('body[data-presentation="'+layout+'"]').waitFor();
}
async function confirmBlock(page,action){
  // A block and an unblock both invalidate the current workspace. Wait
  // for an actual reload instead of observing the previous tab's controls.
  await Promise.all([page.waitForEvent('load'),page.locator('#safety-confirm-'+action).click()]);
  await menu(page).waitFor();
  assert(new URL(page.url()).hash.includes('library=maps'));
}
async function reopen(page,url,hidden){
  // A fresh document forces a real read even if only the hash changed.
  const workspace=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/workspace');
  await page.goto(url.replace('/#','/index.html#'));
  const response=await workspace;
  assert.equal(response.status(),200);
  assert(!(await response.text()).includes(hidden),'Unavailable data must be absent from the API response.');
  await menu(page).waitFor();
  assert(!(await page.locator('body').innerText()).includes(hidden));
}
try{
  const a=await publish(alice,claim),b=await publish(bob,'Try a small pilot first');
  const {comparisonThread}=await startAccountComparison(store,bob.id,{aMapId:a.mapId,bMapId:b.mapId});
  let entry;
  await save(bob,ws=>{
    const ask=(body,action)=>makeDiscussion(ws,{kind:'interaction',action,comparisonId:comparisonThread.id,
      target:a,body,interaction:{mode:'inquiry',options:[]}},bob.id);
    entry=ask(question,'request_explanation');
    ws.discussions.push(entry,ask(other,'request_reason'));
  });
  const source=layout=>route({source:a.mapId,node:a.nodeId,layout});
  const inquiry=layout=>route({comparison:comparisonThread.id,view:'inquiry',entry:entry.id,layout});
  const reader=await signedIn(bob,320),owner=await signedIn(alice,1280);
  const nodeAction=reader.locator('#reference-detail .member-safety-action');
  const messageAction=owner.locator('.discussion-popover > .member-safety-action');

  // Previewing and cancelling is harmless in both presentations.
  await visit(reader,source('outline'),'outline');
  await enter(reader,nodeAction);
  assert.match(await nodeAction.getAttribute('aria-label'),/Node by Alice/);
  await enlargeSafetyDialog(reader);
  await reader.locator('#safety-report').press('Enter');
  await tabTo(reader,'#safety-close');
  await tabTo(reader,'#safety-reason');
  await reader.locator('#safety-preview').press('Enter');
  const reason=reader.locator('#safety-reason');
  assert(await reason.evaluate(el=>el.required&&el===document.activeElement&&
    el.getAttribute('aria-invalid')==='true'&&document.getElementById(el.getAttribute('aria-describedby')).checkVisibility()));
  await reason.selectOption({index:1});
  assert.equal(await reason.getAttribute('aria-invalid'),null);
  await reader.evaluate(()=>document.documentElement.style.fontSize='');
  await reader.setViewportSize({width:320,height:700});
  await dialog(reader).getByRole('button',{name:'Back',exact:true}).click();
  const nodeEvidence=await preview(reader);
  await reader.locator('#safety-submit').waitFor();
  assert(nodeEvidence.includes(claim)&&!nodeEvidence.includes(question));
  assert.match(await reader.locator('#safety-retention').innerText(),/30 days.*until the next cleanup/);
  await escape(reader,nodeAction);
  await reader.setViewportSize({width:1280,height:860});
  await visit(reader,source('canvas'),'canvas');
  await enter(reader,nodeAction);
  await reader.locator('#safety-block').click();
  await reader.locator('#safety-confirm-block').waitFor();
  assert.match(await reader.locator('#safety-exceptions').innerText(),/shared maps.*submitted reports/);
  await escape(reader,nodeAction);
  assert.equal(count('report'),0);assert.equal(count('block'),0);

  // Viewing account controls must leave an in-progress child untouched.
  await owner.goto(route({map:a.mapId,layout:'outline'}));
  assert.equal(await owner.locator('#outline-map .member-safety-action').count(),0);
  await owner.locator('[data-outline-action=add]:visible').first().click();
  await owner.locator('#child-title').fill('An unfinished thought');
  await settings(owner);
  assert(!(await owner.locator('#safety-queue').isVisible()));
  assert.equal(await owner.locator('#safety-inspect').count(),0);
  await dialog(owner).getByText('Block a member',{exact:true}).click();
  await owner.locator('#safety-search').fill('Alice');
  assert.equal(await owner.locator('#safety-matches button').count(),0);
  await owner.locator('#safety-search').fill('bob');
  await dialog(owner).getByRole('status').filter({hasText:'1 matching member.'}).waitFor();
  const blockResult=owner.getByRole('button',{name:'Block Bob · Bob library plan'});
  await blockResult.press('Enter');
  await dialog(owner).getByRole('button',{name:'Cancel'}).press('Enter');
  assert.equal(await owner.locator('#safety-search').inputValue(),'bob');
  assert(await blockResult.evaluate(el=>el===document.activeElement));
  await owner.keyboard.press('Enter');
  await owner.locator('#safety-confirm-block').click();
  await owner.locator('#safety-status').filter({hasText:'Finish or cancel'}).waitFor();
  assert.equal(count('block'),0);
  await escape(owner,menu(owner));
  assert.equal(await owner.locator('#child-title').inputValue(),'An unfinished thought');
  await owner.locator('#cancel-child').click();

  await visit(owner,inquiry('canvas'),'canvas');
  await enter(owner,messageAction);
  await escape(owner,messageAction);
  await owner.setViewportSize({width:320,height:700});
  await visit(owner,inquiry('outline'),'outline');
  await enter(owner,messageAction);
  const evidence=await preview(owner,note);
  const submit=owner.locator('#safety-submit');
  await submit.waitFor();
  assert(evidence.includes(question)&&evidence.includes(note)&&!evidence.includes(other));
  assert.equal(count('report'),0,'Only an explicit confirmation should submit evidence.');
  await submit.evaluate(el=>{el.click();el.click();});
  await owner.locator('#safety-status').filter({hasText:'Report submitted.'}).waitFor();
  assert.equal(count('report'),1);
  assert.equal(count('block'),0,'Reporting and blocking are separate choices.');

  await owner.locator('#safety-block').click();
  await confirmBlock(owner,'block');
  assert.equal(count('block'),1);
  // Reopening saved links on either side cannot restore blocked content.
  await reopen(reader,source('outline'),claim);
  assert.equal(await nodeAction.count(),0);
  await reopen(owner,inquiry('outline'),question);
  assert.equal(await messageAction.count(),0);

  // Even the admin loses ordinary map access when blocked. The inbox
  // still contains the one report Alice explicitly sent.
  await store.block(alice.id,outsider.id,true);
  const reviewer=await signedIn(outsider,1280);
  await reopen(reviewer,source('outline'),claim);
  await settings(reviewer);
  assert(await reviewer.locator('#safety-inspect').isVisible());
  await reviewer.locator('#safety-queue').click();
  await dialog(reviewer).getByText(note,{exact:false}).first().waitFor();
  const visible=await dialog(reviewer).innerText();
  assert(visible.includes(question)&&!visible.includes(other));
  assert.equal(count('queue'),1);
  await reviewer.locator('.safety-resolve').click();
  await reviewer.locator('#safety-confirm-resolve').waitFor();
  await dialog(reviewer).getByRole('button',{name:'Cancel'}).press('Enter');
  await reviewer.locator('.safety-resolve:focus').waitFor();
  await reviewer.keyboard.press('Enter');
  assert.equal(count('resolve'),0);
  await Promise.all([
    reviewer.waitForResponse(r=>r.url().endsWith('/api/safety/resolve')),
    reviewer.locator('#safety-confirm-resolve').click()
  ]);
  await reviewer.getByRole('button',{name:'Return to queue'}).click();
  await dialog(reviewer).getByText('No reports awaiting review.').waitFor();
  assert.equal(count('resolve'),1);

  // Reopening Safety refreshes permissions even if this tab previously
  // had both. Inspection remains separate from the closed report inbox.
  delete env.REPORT_ADMIN_ID;
  await dialog(reviewer).getByRole('button',{name:'Back'}).click();
  await reviewer.locator('#safety-inspect').waitFor();
  assert.equal(await reviewer.locator('#safety-queue').count(),0);
  await reviewer.locator('#safety-inspect').press('Enter');
  const results=reviewer.locator('article.safety-shared-map');
  await results.filter({hasText:'Bob library plan'}).waitFor();
  const search=reviewer.locator('#safety-inspect-search');
  await search.fill('Alice');
  await search.press('Enter');
  const shared=results.filter({hasText:'Alice library plan'});
  await shared.waitFor();
  assert.equal(await results.count(),1);
  await shared.locator('.safety-inspect-map').click();
  await reviewer.locator('.safety-inspect-node').filter({hasText:claim}).waitFor();
  assert.equal(count('shared'),2);
  assert.equal(count('inspect'),1);
  assert.match(await reviewer.locator('#safety-map-heading').innerText(),/Alice library plan\s+By Alice · Read only/);
  const inspected=await dialog(reviewer).innerText();
  assert(!inspected.includes(question)&&!inspected.includes(other)&&!inspected.includes(note));
  assert.equal(await dialog(reviewer).locator('a,input,textarea,select,[contenteditable=true],button:not(#safety-close,#safety-inspect-back)').count(),0);
  await reviewer.locator('#safety-inspect-back').click();
  await shared.locator('.safety-inspect-map:focus').waitFor();
  assert.equal(await search.inputValue(),'Alice');
  await escape(reviewer,menu(reviewer));
  assert(!(await reviewer.locator('body').innerText()).includes(claim));
  await store.block(alice.id,outsider.id,false);

  await settings(owner);
  await owner.locator('.safety-unblock').click();
  await confirmBlock(owner,'unblock');
  assert.equal(count('block'),2);
  await owner.goto(inquiry('outline'));await messageAction.waitFor();
  await owner.locator('#activity-open').click();
  await owner.locator('#activity-dialog').getByText(/shown · 0 unread/).waitFor();
  await reader.goto(source('outline'));await nodeAction.waitFor();
  assert.equal(await owner.locator('#activity-open').getAttribute('data-unread'),'0');

  // With Alice now the sole admin, reporting her node would disclose
  // Bob's identity directly to her. He can still leave without sending.
  env.REPORT_ADMIN_ID=env.TEST_ACCOUNT_ADMIN_ID=alice.id;
  await reader.reload();
  for(const cancel of [true,false]){
    await enter(reader,nodeAction);
    assert((await preview(reader)).includes(claim));
    assert.match(await dialog(reader).innerText(),/reporting the admin.*directly.*identity/i);
    assert.equal(await reader.locator('#safety-submit').count(),0);
    await reader.locator('#safety-check-recipient').click();
    assert.match(await reader.locator('#safety-title').innerText(),/Send directly to/);
    assert.match(await dialog(reader).innerText(),/Alice is the Harmonious admin and the only recipient/);
    assert.equal(await reader.locator('#safety-submit').innerText(),'Send directly to Alice');
    assert.match(await reader.locator('#safety-submit').getAttribute('aria-describedby'),/safety-retention/);
    assert.match(await reader.locator('#safety-retention').innerText(),/30 days.*until the next cleanup/);
    assert.equal(count('report'),1);
    if(cancel){
      await enlargeSafetyDialog(reader);
      await tabTo(reader,'#safety-close');
      await tabTo(reader,'#member-safety-dialog .safety-actions button:first-child');
      await tabTo(reader,'#safety-block');
      await tabTo(reader,'#safety-submit');
      assert.match(await reader.locator('#safety-submit').evaluate(el=>el.getAttribute('aria-describedby')
        .split(' ').map(id=>document.getElementById(id).textContent).join(' ')),/only recipient.*account ID/);
      await tabTo(reader,'#safety-block',true);
      await reader.keyboard.press('Enter');
      await dialog(reader).getByRole('button',{name:'Cancel'}).press('Enter');
      assert(await reader.locator('#safety-block:focus').isVisible());
      assert.equal(await reader.locator('#safety-submit').innerText(),'Send directly to Alice');
      await escape(reader,nodeAction);
      await reader.evaluate(()=>document.documentElement.style.fontSize='');
      await reader.setViewportSize({width:1280,height:860});
    }
    else await reader.locator('#safety-submit').click();
  }
  await reader.locator('#safety-status').filter({hasText:'Report submitted.'}).waitFor();
  assert.equal(count('report'),2);

  await owner.reload();
  await settings(owner);
  assert.equal(await owner.locator('#safety-inspect').count(),0,'Inbox access alone must not grant inspection.');
  await owner.locator('#safety-queue').click();
  await dialog(owner).getByText(/About you/).waitFor();
  assert((await dialog(owner).innerText()).includes(claim));
  assert.equal(await dialog(owner).getByRole('button',{name:/Resolve/}).count(),0);
  await dialog(owner).getByRole('button',{name:/Acknowledge/}).click();
  assert.equal(count('acknowledge'),0);
  await dialog(owner).getByRole('button',{name:'Acknowledge and remove'}).click();
  await dialog(owner).getByRole('button',{name:'Return to queue'}).click();
  await dialog(owner).getByText('No reports awaiting review.').waitFor();
  assert.equal(count('acknowledge'),1);
  assert.equal(count('resolve'),1);

  // No approved reviewer means preview-only. It must never look like a
  // report was submitted, or send the evidence to an unstaffed queue.
  delete env.REPORT_ADMIN_ID;
  env.MODERATION_ADMIN_ID=alice.id;
  await reader.reload();
  await enter(reader,nodeAction);
  assert.match(await dialog(reader).innerText(),/harassment/);
  assert.match(await dialog(reader).innerText(),/no one will receive it/);
  await reader.locator('#safety-block').click();
  const exceptions=await reader.locator('#safety-exceptions').innerText();
  assert(exceptions.includes('shared maps')&&!exceptions.includes('submitted reports'));
  await dialog(reader).getByRole('button',{name:'Cancel'}).click();
  assert.equal(await reader.locator('#safety-report').innerText(),'Prepare report');
  assert((await preview(reader)).includes(claim));
  assert.match(await dialog(reader).innerText(),/admin can’t receive this report/i);
  assert.equal(await reader.locator('#safety-retention').count(),0);
  assert.equal(await reader.locator('#safety-submit').count(),0);
  assert.equal(count('report'),2);
  await escape(reader,nodeAction);
  assert.deepEqual(errors,[]);
  console.log('Member safety checks passed for evidence, direct consent, admin inspection, shared nodes, private inquiries, old links, unblock and keyboard focus.');
}finally{await browser.close();await db.close();}
