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
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode,view} from './accounts.test.mjs';
import {synchronizeIdeas,createOwnedMap} from '../dist/adoption.mjs';

const store=memoryStore();
const source='Request a source',pair='Ask about two views',question='How do these two views fit together?';
const fares='Make city buses free',service='Run buses more often';
async function setup(actor,titles){
  await seedActor(store,actor);
  const targets=[];
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.name=actor.name+' on transport';map.visibility='shared';
    for(const title of titles){
      const node=addNode(ws,actor,title);
      Object.assign(node,{parent:'action',kind:'position',summary:'',details:'',confidence:null});
      targets.push({type:'node',mapId:map.id,nodeId:node.id});
    }
    synchronizeIdeas(ws,map);
    if(actor===bob){
      const other=createOwnedMap(ws,{ownerId:actor.id,name:'Another map'});
      other.visibility='shared';
      other.nodes.push({...map.nodes.find(n=>n.id===targets[0].nodeId),id:crypto.randomUUID(),title:'On a different map',ideaId:undefined,ideaVersion:undefined});
      synchronizeIdeas(ws,other);
    }
  });
  return targets;
}
const [mine]=await setup(alice,['Discount bus passes']);
const [target,second]=await setup(bob,[fares,service]);
const workspace=async(actor=alice)=>(await view(store,actor)).workspace;
const {browser,visit,writes,errors,env}=await dialogueBrowser(store);
const panel=p=>p.locator('.discussion-popover');
const button=(p,name)=>panel(p).getByRole('button',{name,exact:true});
const click=(p,name)=>button(p,name).click();
const field=p=>panel(p).locator('#interaction-comment');
const fit=async p=>assert(await panel(p).evaluate(el=>document.documentElement.scrollWidth<=innerWidth&&el.scrollWidth<=el.clientWidth+1));
const open=async(p,route)=>p.goto(env.APP_ORIGIN+'/?visit='+crypto.randomUUID()+'#'+new URLSearchParams(route));
const detail=(p,name)=>p.locator('#reference-detail').getByRole('button',{name,exact:true});
const saved=async(p,label)=>{
  const n=writes.length;
  await click(p,label);
  await button(p,'Edit').waitFor();
  const changes=writes.slice(n);
  assert.deepEqual(changes.map(c=>c.kind),['discussion']);
  return (await workspace()).discussions.find(r=>r.id===changes[0].id);
};
const choose=async p=>{
  const rows=panel(p).locator('.interaction-node-results button');
  await rows.first().waitFor();
  assert.deepEqual(await rows.evaluateAll(list=>list.map(b=>[b.dataset.mapId,b.dataset.nodeId])),[[second.mapId,second.nodeId]]);
  assert.equal(await panel(p).locator('.interaction-mine').count(),0);
  assert.equal(await button(p,'Create a node in my map').count(),0);
  await rows.first().click();
  assert((await panel(p).locator('.interaction-reference-preview').innerText()).includes(service));
  assert((await panel(p).locator('.interaction-context').innerText()).includes(fares));
};
let a,b;
try{
  a=await visit(alice,1366);b=await visit(bob,320);
  for(const page of [a,b])page.setDefaultTimeout(20000);
  // A suggestion and a direct visit both arrive at the shared source view.
  await open(a,{source:target.mapId,node:target.nodeId,layout:'canvas'});
  await detail(a,source).click();
  await a.locator('#cancel-comparison-setup').click();
  await detail(a,source).waitFor();
  assert.equal((await workspace()).comparisonThreads.length,0);
  await detail(a,source).click();
  await a.locator('#compare-map-a').selectOption(mine.mapId);
  assert.equal(await a.locator('#compare-map-b').inputValue(),target.mapId);
  assert.equal(await a.locator('#start-comparison').innerText(),'Create comparison');
  assert.match(await a.locator('#comparison-map-help').innerText(),/sends no question/);
  await a.locator('#start-comparison').click();
  await field(a).waitFor();
  assert.match(await panel(a).innerText(),/Only you and Bob/);
  assert.equal(writes.length,0);
  await click(a,'Cancel');
  const [thread]=(await workspace()).comparisonThreads;
  assert.equal((await workspace()).discussions.length,0);
  await open(a,{comparison:thread.id,map:target.mapId,node:target.nodeId,view:'compare',layout:'canvas'});
  await click(a,source);
  const comment='Which survey looked at ridership?';
  await field(a).fill(comment);
  const ask=await saved(a,'Send request');
  assert.deepEqual(ask.target,target);
  assert.equal(ask.action,'request_reason');
  assert.deepEqual(ask.interaction.options,['source']);
  assert.equal(ask.body,comment);
  assert.equal(ask.interaction.recipientId,bob.id);
  await open(b,{comparison:thread.id,entry:ask.id,view:'inquiry',layout:'outline'});
  await button(b,'Respond').waitFor();
  assert.match(await panel(b).innerText(),/Evidence or a source/);
  await fit(b);

  // The second view must be a distinct, ordinary node on the same shared map.
  const route={comparison:thread.id,map:target.mapId,node:target.nodeId,view:'inquiry',layout:'outline'};
  await a.setViewportSize({width:360,height:750});
  await open(a,route);
  await click(a,pair);
  await fit(a);
  const description=await panel(a).locator('#interaction-node-search').evaluate(input=>
    (input.getAttribute('aria-describedby')||'').split(' ').map(id=>document.getElementById(id)?.innerText).join(' '));
  assert(description.includes(fares));
  assert.equal(await field(a).inputValue(),question);
  await click(a,'Send request');
  await panel(a).getByRole('alert').waitFor();
  assert.equal(writes.length,1);
  await choose(a);
  assert.equal(await panel(a).getByRole("alert").count(),0);
  await fit(a);
  const linked=await saved(a,'Send request');
  assert.equal(linked.action,'request_explanation');
  assert.deepEqual(linked.target,target);
  assert.equal(linked.body,question);
  assert.deepEqual(linked.interaction.reference.target,second);
  await open(b,{comparison:thread.id,entry:linked.id,view:'inquiry',layout:'outline'});
  await button(b,'Respond').waitFor();
  await fit(b);
  for(const text of [question,fares,service])assert((await panel(b).innerText()).includes(text));
  await click(b,'Respond');
  await panel(b).locator('input[value="answer"]').check();
  const reply='Free fares first, then extra buses if ridership grows.';
  await field(b).fill(reply);
  const answer=await saved(b,'Send response');
  assert.deepEqual(answer.target,{type:'entry',entryId:linked.id});
  await a.reload();
  const row=panel(a).locator('[data-entry="'+answer.id+'"]');
  await row.waitFor();
  assert((await row.innerText()).includes(reply));
  await row.click();
  assert((await panel(a).innerText()).includes(question));
  await click(a,'Back to Request explanation');
  await click(a,'Show referenced node');
  await a.locator('#reference-detail h2').filter({hasText:service}).waitFor();
  assert.equal(writes.length,3);

  // Private maps stay private. A visibility change on another device
  // must never silently convert a private save to a shared message.
  const visibility=state=>edit(store,alice,ws=>{ws.maps.find(m=>m.id===mine.mapId).visibility=state;});
  await visibility('private');
  await open(a,{source:target.mapId,node:target.nodeId,layout:'outline'});
  await detail(a,source).click();
  await a.locator('#compare-map-a').selectOption(mine.mapId);
  assert.match(await a.locator('#comparison-map-help').innerText(),/save a question for yourself.*Map settings/);
  await a.locator('#start-comparison').click();
  await button(a,'Save for myself').waitFor();
  assert.equal(await button(a,'Send request').count(),0);
  assert.match(await panel(a).locator('.interaction-audience').innerText(),/Only you.*private.*earlier messages[\s\S]*Map settings/);
  await field(a).fill('A note meant for me alone');
  await visibility('shared');
  await click(a,'Save for myself');
  await panel(a).getByRole('alert').waitFor();
  assert.equal(await field(a).inputValue(),'A note meant for me alone');
  assert.equal(writes.length,3);
  a.once('dialog',dialog=>dialog.accept());
  await click(a,'Cancel');

  // Share from a different tab *after* the Worker has read the private
  // map and just before the write. The retried transaction must fail closed.
  await visibility('private');
  await open(a,route);
  await click(a,source);
  await field(a).fill('Do not send my draft');
  const commit=store.commit;
  let raced=false;
  store.commit=async function(actor,generation,changes,...rest){
    if(!raced&&changes.some(c=>c.kind==='discussion')){
      raced=true;
      await visibility('shared');
    }
    return commit.call(this,actor,generation,changes,...rest);
  };
  await click(a,'Save for myself');
  await panel(a).getByRole('alert').filter({hasText:/audience changed/}).waitFor();
  store.commit=commit;
  assert(raced);
  assert.equal(await field(a).inputValue(),'Do not send my draft');
  assert.deepEqual(errors.splice(0),[['/api/workspace',409]]);
  for(const actor of [alice,bob])assert(!(await workspace(actor)).discussions.some(r=>r.body==='Do not send my draft'));
  assert.equal(writes.length,4,'One rejected attempt and no second submission');
  a.once('dialog',dialog=>dialog.accept());
  await click(a,'Cancel');

  // A remote change while choosing or composing cannot redirect the question.
  await open(a,route);
  await click(a,pair);
  await choose(a);
  assert.equal(await panel(a).getByRole("alert").count(),0);
  await edit(store,bob,ws=>{
    const map=ws.maps.find(m=>m.id===second.mapId);
    map.nodes.find(n=>n.id===second.nodeId).title='Expand service on weekends';
    synchronizeIdeas(ws,map);
  });
  await click(a,'Send request');
  await panel(a).getByRole('alert').waitFor();
  assert.equal(await field(a).inputValue(),question);
  assert.equal(writes.length,4);
  a.once('dialog',dialog=>dialog.accept());
  await click(a,'Cancel');
  await open(a,route);
  await click(a,pair);
  await panel(a).locator('.interaction-node-results button').first().click();
  await edit(store,bob,ws=>{ws.maps.find(m=>m.id===second.mapId).visibility='private';});
  await click(a,'Send request');
  await panel(a).getByRole('alert').waitFor();
  assert(!(await panel(a).innerText()).includes(fares));
  assert(!(await panel(a).innerText()).includes('Expand service on weekends'));
  assert.equal(writes.length,4);
  assert.deepEqual(errors,[]);
  console.log('Node requests: shared-map entry, cancellation, source, same-map second view, response, return and withdrawn access passed in Canvas and Outline.');
}catch(error){
  console.error(errors);
  for(const p of [a,b].filter(Boolean))console.error((await p.locator('body').innerText()).slice(-1250));
  throw error;
}finally{await browser.close()}
