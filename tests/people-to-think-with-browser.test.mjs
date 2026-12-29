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
import {clientAssets} from '../scripts/client-assets.mjs';
import {PILOT_VERSION,LOCAL_VERSION,questionnaireDefinition} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {alice,bob,edit,memoryStore,seedActor} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';

const store=memoryStore();
const {visit,browser,env,errors,writes}=await dialogueBrowser(store);
const assets=await clientAssets(),origin=env.APP_ORIGIN;
const styleLinks=assets['/'].body.match(/<link rel="stylesheet"[^>]+>/g).join('');
const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+styleLinks+
  '<dialog class="questionnaire-dialog"><div class="questionnaire-content"></div></dialog>';
try{
  const page=await visit(null,1366);
  await page.route(origin+'/',route=>route.fulfill({body:html,contentType:'text/html'}));
  page.on('request',request=>{
    const url=new URL(request.url());
    if(request.method()!=='GET'||url.origin!==origin||url.pathname.startsWith('/api/'))
      errors.push([request.method(),url.pathname]);
  });
  await page.goto(origin);
  await page.evaluate(()=>document.querySelector('dialog').showModal());
  const map=(id,ratings,version=PILOT_VERSION)=>{
    const nodes=[],philosophyNodes=[];
    for(const {id:item,frame} of questionnaireDefinition(version).items){
      if(!Object.hasOwn(ratings,item))continue;
      (frame==='philosophy'?philosophyNodes:nodes).push({id:id+'-node-'+item,questionnaireItem:item,
        questionnaireRating:ratings[item],title:'An edited title',details:'Personal note'});
    }
    return {id,name:id+' map',ownerId:id,visibility:'shared',questionnaire:{status:'submitted',version},nodes,philosophyNodes};
  };
  const render=(self,maps,important=[])=>page.evaluate(async({self,maps,important})=>{
    const {peopleToThinkWith}=await import('/people-to-think-with.mjs');
    const result=peopleToThinkWith({map:self,maps,important:new Set(important),nameFor:other=>{
      if(other.id.startsWith('excluded'))throw Error('Looked up an ineligible owner');
      return other.ownerId;
    },onOpen:(other,node)=>document.body.dataset.opened=other.id+' '+node.id});
    document.querySelector('.questionnaire-content').replaceChildren(result);
    await document.fonts.ready;
  },{self,maps,important});
  const section=page.locator('.people-to-think-with'),card=section.locator('.thinking-contrast');
  const points=section.locator('.compass-point'),choices=section.locator('.thinking-choice');
  const checkFit=async(width,size='100%')=>{
    await page.setViewportSize({width,height:820});
    await page.evaluate(size=>document.documentElement.style.fontSize=size,size);
    assert(await section.evaluate(el=>[el,el.parentElement,el.closest('dialog')].every(e=>e.scrollWidth<=e.clientWidth+1)),
      'Results fit '+width+' pixels at '+size);
  };

  const guest={...map('self',{4:5,5:2,6:4,9:3}),visibility:'private'};
  await render(guest,null,[4]);
  assert.match(await section.innerText(),/fictional/i);
  assert.equal(await choices.count(),3);
  assert.equal(await section.locator('.thinking-open').count(),0);
  assert.equal(await points.count(),4);
  const position=await section.locator('.thinking-self').evaluate(el=>[el.style.left,el.style.top]);
  assert.deepEqual(position,['25%','75%'],'Importance does not affect placement');
  assert.match(await card.innerText(),/Important to you/);
  assert.match(await card.innerText(),/local taxes to make city buses free/);
  assert.match(await card.innerText(),/free fares/);
  for(const width of [1366,390,320])await checkFit(width);
  await checkFit(320,'200%');
  await checkFit(390);
  await choices.last().press('Enter');
  assert.equal(await choices.last().getAttribute('aria-pressed'),'true');
  assert.equal(await section.locator('.thinking-selected').count(),1);

  // Same point, different answers. Only one suggestion per owner, including
  // when their other shared maps would also be eligible.
  const ratings={1:2,4:3,5:3,6:3,9:3,10:3,11:3};
  const me=map('self',ratings);
  const near=map('Near',{...ratings,1:5}),middle=map('Middle',{...ratings,1:5,9:5});
  const far=map('Far',{...ratings,1:5,9:5,11:1,4:1});
  const between=map('Between',{...ratings,1:5,9:4});
  const excluded=map('excluded',{1:5});
  await render(me,[middle,far,near,between,{...near,id:'another'},me,
    {...excluded,visibility:'private'},{...excluded,unavailable:true},{...excluded,deletedAt:'2026-01-01'},
    {...excluded,questionnaire:{status:'draft',version:PILOT_VERSION}},map('excluded-form',{1:5},LOCAL_VERSION)]);
  assert.deepEqual(await choices.locator('strong').allTextContents(),['Near','Middle','Far']);
  assert.equal(await points.count(),4);
  assert.equal(await section.locator('.thinking-self').innerText(),'3');
  assert.match(await card.innerText(),/What’s true today/);
  assert(!/Personal note|excluded|fictional/.test(await section.innerText()));
  await choices.last().click();
  await card.locator('.thinking-open').click();
  assert.equal(await page.locator('body').getAttribute('data-opened'),'Far Far-node-1');

  const noScore=map('No point',{6:1,1:5});
  await render(guest,[near,middle,far,noScore],[6]);
  assert.equal(await choices.first().locator('strong').innerText(),'No point');
  assert.match(await card.innerText(),/Important to you/);
  await card.locator('.thinking-open').press('Enter');
  assert.equal(await page.locator('body').getAttribute('data-opened'),'No point No point-node-6');
  const local=map('Local',{1:1,2:3,3:null},LOCAL_VERSION);
  await render(local,[map('<img src=x>'+('Long'.repeat(24)),{1:1,2:4,3:5},LOCAL_VERSION)]);
  assert.equal(await points.count(),0);
  assert.equal(await section.locator('img').count(),0);
  assert.match(await card.innerText(),/written comments/);
  assert.match(await card.innerText(),/Neither agree nor disagree/);
  await checkFit(320);
  await render(local,null);
  assert.equal(await points.count(),0);
  assert.equal(await choices.count(),3);
  await render(map('self',{1:null}),[near]);
  assert.equal(await choices.count(),0);
  assert.equal(await section.locator('.thinking-self').count(),0);
  assert.match(await section.innerText(),/needs more ratings/);
  await render(guest,[]);
  assert.equal(await points.count(),1);
  assert.equal(await choices.count(),0);
  assert(!/fictional/i.test(await section.innerText()));
  assert.deepEqual(errors,[]);
  assert(await page.evaluate(()=>!localStorage.length&&!sessionStorage.length&&!document.cookie));
  await page.close();

  // Real signed-in results, including access checks on navigation and on
  // the periodic refresh. No action here may share Alice's own private map.
  async function answer(actor,rating){
    await seedActor(store,actor);
    let map;
    await edit(store,actor,ws=>{
      map=ws.maps.find(m=>m.ownerId===actor.id);
      startQuestionnaire(map);
      submitQuestionnaire(map,{4:{rating},5:{rating:3},6:{rating},9:{rating:3}});
      synchronizeIdeas(ws,map);
    });
    return map;
  }
  const mine=await answer(alice,5),other=await answer(bob,1);
  const share=visible=>edit(store,bob,ws=>{
    ws.maps.find(m=>m.id===other.id).visibility=visible?'shared':'private';
  });
  await share(true);
  const member=await visit(alice,390);
  await member.clock.install();
  const open=member.locator('.thinking-open');
  const results=async()=>{
    await member.goto(origin+'/#map='+mine.id);
    await member.locator('#map-questionnaire').click();
    await open.waitFor();
    assert.match(await member.locator('.thinking-contrast').innerText(),/Bob/);
  };
  await results();
  await open.click();
  await member.locator('#outline-source').waitFor();
  const node=other.nodes.find(n=>n.questionnaireItem===4);
  assert.equal(await member.locator('#outline-source .outline-node.selected').getAttribute('data-node-id'),node.id);
  await member.locator('#source-questionnaire').click();
  await member.locator('#questionnaire-dialog[open]').waitFor();
  assert.equal(await member.locator('.people-to-think-with').count(),0,'Viewing another map never suggests people on their behalf');
  await member.locator('#questionnaire-dismiss').click();
  await member.goto('about:blank');
  await results();
  await member.locator('#questionnaire-change-6').click();
  await member.getByRole('checkbox',{name:'Priority issue for question 6 · Philosophy',exact:true}).check();
  await member.locator('#questionnaire-edit-save').click();
  await member.locator('.thinking-contrast').filter({hasText:'Important to you'}).waitFor();
  assert.equal(writes.length,0,'A private importance mark alone must not write a map revision');
  await open.click();
  const philosophy=other.philosophyNodes.find(n=>n.questionnaireItem===6);
  await member.locator('[data-philosophy-node="'+philosophy.id+'"]:focus').waitFor();
  await member.locator('#questionnaire-dismiss').click();

  await member.goto('about:blank');
  await results();
  await share(false);
  await open.click();
  await member.locator('#workspace-message').filter({hasText:/no longer available/}).waitFor();
  assert.equal(new URLSearchParams(new URL(member.url()).hash.slice(1)).get('map'),mine.id);
  await share(true);
  await member.goto('about:blank');
  await results();
  await share(false);
  await member.clock.fastForward(31000);
  await open.waitFor({state:'detached'});
  assert.doesNotMatch(await member.locator('#questionnaire-dialog[open]').innerText(),/Bob/);
  assert.equal(writes.length,0,'Reading suggestions and opening ideas must not save or share anything');
  assert.deepEqual(errors,[]);
  console.log('People to think with passed for guest examples, personal and shared positions, version and access filters, priorities, range, specific nodes and sparse answers.');
}finally{await browser.close();}
