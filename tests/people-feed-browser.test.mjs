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
*/
import assert from 'node:assert/strict';
import {alice,bob,memoryStore,seedActor,edit} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {accountWorkspace} from '../worker/account-api.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {PILOT_VERSION,LOCAL_VERSION,questionnaireDefinition,questionnaireTitle} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const store=memoryStore();
let blocked=[];
store.accountSnapshot=async id=>({...await store.snapshot(),blockedIds:id===alice.id?blocked:[]});
const others=['Cal','Devon','Eden'].map(name=>({name,id:crypto.randomUUID()}));
for(const actor of [alice,bob,...others])await seedActor(store,actor);
async function answer(actor,name,rating,version=PILOT_VERSION){
  let map;
  await edit(store,actor,ws=>{
    map=ws.maps.find(m=>m.ownerId===actor.id&&!m.questionnaire)||createOwnedMap(ws,{ownerId:actor.id,name});
    map.name=name;
    startQuestionnaire(map,version);
    submitQuestionnaire(map,version===PILOT_VERSION?
      {4:{rating,note:'Never include this note in the feed.'},5:{rating:3},6:{rating},9:{rating:3}}:{1:{rating}});
    synchronizeIdeas(ws,map);
  });
  return map;
}
const share=(actor,map,visible=true)=>edit(store,actor,ws=>{
  ws.maps.find(other=>other.id===map.id).visibility=visible?'shared':'private';
});
const mine=await answer(alice,'My private map',5),twin=await answer(alice,mine.name,1);
const local=await answer(alice,mine.name,2,LOCAL_VERSION);
const peer=await answer(bob,'Public transit',1);
const extra=[];
for(const actor of others)extra.push(await answer(actor,actor.name+' map',2));

const {visit,browser,env,errors,writes}=await dialogueBrowser(store);
const page=await visit(alice,390);
const feed=page.locator('#people-feed[open]'),trigger=page.locator('#library-people');
const select=feed.locator('select'),cards=feed.locator('article');
const refresh=feed.getByRole('button',{name:'Refresh',exact:true});
const noCards=async()=>{
  await feed.getByText('Review my answers').waitFor();
  assert.equal(await cards.count(),0);
  assert.doesNotMatch(await feed.innerText(),/Bob|fictional|Public transit|Never include/);
};
const waitForBob=()=>cards.filter({hasText:'Bob'}).waitFor();
const goHome=()=>page.getByRole('button',{name:'Map Library',exact:true}).click();
const fit=async()=>assert(await feed.evaluate(d=>[d,...d.querySelectorAll('.questionnaire-content,article')].every(
  el=>el.scrollWidth<=el.clientWidth+1)),'No horizontal scroll in the feed');
page.on('request',req=>{if(req.method()!=='GET')errors.push('Unexpected write');});
try{
  await page.clock.install();
  await page.goto(env.APP_ORIGIN+'/#map='+mine.id);
  await page.locator('#map-questionnaire').waitFor();
  await goHome();
  await trigger.click();
  await noCards();
  assert.equal(await select.inputValue(),mine.id);
  // Even same-day copies of the same questionnaire must be distinguishable.
  const labels=await select.evaluate(el=>Object.fromEntries([...el.options].map(o=>[o.value,o.text])));
  assert.equal(new Set(Object.values(labels)).size,3);
  for(const map of [mine,twin,local]){
    assert.match(labels[map.id],/^My private map \([123]\)/);
    assert(labels[map.id].includes(questionnaireTitle(questionnaireDefinition(map.questionnaire.version))));
    assert.doesNotMatch(labels[map.id],/Invalid Date/);
  }
  await share(bob,peer);
  await refresh.press('Enter');
  await waitForBob();
  assert(await refresh.evaluate(el=>el===document.activeElement),'A keyboard refresh retains focus');
  assert.equal(await cards.count(),1);
  assert.match(await cards.innerText(),/local taxes to make city buses free/);
  assert.match(await cards.innerText(),/free fares/);
  assert.equal(await cards.locator('dd').count(),2);
  assert.doesNotMatch(await feed.innerText(),/Never include/);
  await fit();
  await page.setViewportSize({width:320,height:720});
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  await fit();
  await page.evaluate(()=>document.documentElement.style.fontSize='');
  await select.selectOption(local.id);
  await noCards();
  await select.selectOption(twin.id);
  await noCards();
  await select.selectOption(mine.id);
  await waitForBob();

  // A revoked share must disappear from an open feed on the next workspace poll.
  await share(bob,peer,false);
  await page.clock.fastForward(31000);
  await noCards();
  await share(bob,peer);
  await refresh.click();
  await waitForBob();
  blocked=[bob.id];
  await page.clock.fastForward(31000);
  await noCards();
  blocked=[];
  await refresh.click();
  await waitForBob();

  // Hold the GET triggered by opening Bob's idea. Its old projection may
  // arrive after switching back to this tab, when the share has been revoked.
  const workspace=env.APP_ORIGIN+'/api/workspace';
  const beforeWithdrawal=await accountWorkspace(store,alice),release=Promise.withResolvers();
  await page.route(workspace,async route=>{
    await release.promise;
    await route.fulfill({json:beforeWithdrawal});
  },{times:1});
  const setHidden=hidden=>page.evaluate(hidden=>{
    if(hidden)Object.defineProperty(document,'hidden',{configurable:true,value:true});
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  const pending=page.waitForRequest(workspace);
  await cards.locator('button').press('Enter');
  await pending;
  await setHidden(true);
  await share(bob,peer,false);
  const fresh=page.waitForRequest(workspace);
  await setHidden(false);
  release.resolve();
  await fresh;
  await noCards();
  assert(!page.url().includes(peer.id),'Returning to a tab must invalidate the earlier click');
  assert.equal(await select.inputValue(),mine.id);
  await share(bob,peer);
  await refresh.click();
  await waitForBob();

  // Sharing can change between the last check and pressing the button.
  await share(bob,peer,false);
  await cards.locator('button').press('Enter');
  await page.locator('#workspace-message').filter({hasText:/no longer available/}).waitFor();
  assert(!page.url().includes(peer.id));
  assert.equal(await page.locator('#people-feed').innerText(),'');
  await share(bob,peer);
  await trigger.click();
  await waitForBob();
  await edit(store,bob,ws=>{
    const map=ws.maps.find(m=>m.id===peer.id);
    map.name='Revised transit map';map.revision++;
  });
  await cards.locator('button').click();
  await feed.waitFor({state:'hidden'});
  await page.locator('#workspace-message').filter({hasText:/no longer available/}).waitFor();
  assert(!page.url().includes(peer.id),'A changed source requires a fresh choice');
  await trigger.click();
  await cards.filter({hasText:'Revised transit map'}).waitFor();
  await cards.locator('button').press('Enter');
  const node=peer.nodes.find(n=>n.questionnaireItem===4);
  await page.locator('#outline-source .outline-node.selected[data-node-id="'+node.id+'"]').waitFor();
  await share(bob,peer,false);
  await page.locator('#library-back-source').filter({hasText:'People to think with'}).click();
  await noCards();
  await page.keyboard.press('Escape');
  await share(bob,peer);

  // Return to a submitted map, mark a priority, and see that issue in the feed.
  // A hash-only navigation keeps the last projection from before Bob shared.
  await page.goto('about:blank');
  await page.goto(env.APP_ORIGIN+'/#map='+mine.id);
  await page.locator('#map-questionnaire').click();
  await page.locator('#questionnaire-change-6').click();
  await page.locator('#questionnaire-important-6').check();
  await page.locator('#questionnaire-edit-save').click();
  await page.locator('.thinking-contrast').filter({hasText:'Important to you'}).waitFor();
  await page.locator('#questionnaire-dismiss').click();
  await goHome();
  await trigger.click();
  await waitForBob();
  assert.match(await cards.innerText(),/Priority issue/);
  await cards.locator('button').click();
  const idea=peer.philosophyNodes.find(n=>n.questionnaireItem===6);
  await page.locator('[data-philosophy-node="'+idea.id+'"]:focus').waitFor();
  await page.locator('#questionnaire-dismiss').click();

  // The next visit sees new contributors without saving a history or priority.
  await page.goto('about:blank');
  for(const [i,actor] of others.entries())await share(actor,extra[i]);
  await page.setViewportSize({width:1366,height:900});
  await page.goto(env.APP_ORIGIN+'/#map='+mine.id);
  await page.locator('#map-questionnaire').waitFor();
  await page.locator('#individual-mode').click();
  await trigger.click();
  await cards.nth(2).waitFor();
  assert.equal(await cards.count(),3);
  assert.equal(new Set(await cards.locator('h3').allTextContents()).size,3);
  assert.doesNotMatch(await feed.innerText(),/Priority issue|Never include/);
  await fit();
  await page.keyboard.press('Escape');
  await page.locator('#library-people:focus').waitFor();
  assert.equal(await page.locator('#people-feed').innerText(),'');
  await trigger.click();
  await cards.nth(2).waitFor();
  await page.route(env.APP_ORIGIN+'/api/workspace',async route=>
    route.fulfill({json:await accountWorkspace(store,bob)}),{times:1});
  await refresh.click();
  await feed.waitFor({state:'hidden'});
  assert.equal(await page.locator('#people-feed').innerText(),'','Changing accounts must remove every card');
  await page.locator('#account-display').filter({hasText:'Bob'}).waitFor();
  assert.deepEqual(errors,[]);
  assert.equal(writes.length,0);
  console.log('People feed passed for returning members, same-name maps, tab changes during navigation, empty and capped results, priorities, exact nodes, revoked shares, blocked peers and read-only navigation.');
}finally{await browser.close();}
