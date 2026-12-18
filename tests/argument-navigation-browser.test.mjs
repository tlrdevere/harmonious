import assert from 'node:assert/strict';
import {startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const store=memoryStore(),nodes={};
for(const actor of [alice,bob]){
  await seedActor(store,actor);
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.visibility='shared';map.name=actor.name+' on city parks';
    const node=addNode(ws,actor,actor===alice?'Plant shade trees along park trails':'Protect open spaces');
    node.parent='action';node.kind='position';
    node.summary=actor===alice?'Start where walkers have the least shade.':'Leave room for games and picnics.';
    nodes[actor.name]={type:'node',mapId:map.id,nodeId:node.id};
    synchronizeIdeas(ws,map);
  });
}
const {comparisonThread}=await startAccountComparison(store,alice.id,{aMapId:nodes.Alice.mapId,bMapId:nodes.Bob.mapId});
const comparison=comparisonThread.id,claim=nodes.Alice;
async function send(actor,body,parent,placement){
  let record;
  await edit(store,actor,ws=>{
    const message=parent?{
      action:'respond',target:{type:'entry',entryId:dispute.id},
      interaction:{mode:'argument',options:['reply'],replyTo:{entryId:parent.id,version:parent.version},placement}
    }:{action:'dispute',target:claim,interaction:{mode:'argument',options:['feasibility']}};
    record=makeDiscussion(ws,{comparisonId:comparison,kind:'interaction',body,...message},actor.id);
    ws.discussions.push(record);
  });
  return record;
}
const dispute=await send(bob,'Who would care for the new trees?');
const first=await send(alice,'Our parks team could run a pilot.',dispute);
const follow=await send(bob,'Which sites did they suggest?',first);
const sibling=await send(bob,'How much would the pilot cost?',first,'below');
const answer=await send(alice,'The southern trail has the least shade. Volunteers counted trees there last summer, and the park has a water supply near the entrance. We could start with a short section and compare it with the western trail.',follow);
const chain=[dispute,first,follow,answer];
for(let i=0;i<12;i++)chain.push(await send(i%2?alice:bob,'Site visit note '+(i+1),chain.at(-1)));
const last=chain.at(-1);
// The newest card and the version a reply actually addressed can differ.
await edit(store,bob,ws=>{
  const index=ws.discussions.findIndex(r=>r.id===follow.id),old=ws.discussions[index];
  ws.discussions[index]=makeDiscussion(ws,{...old,body:'Which trail should come first?'},bob.id,old);
});
const {browser,env,visit,errors,writes}=await dialogueBrowser(store);
try{
  const page=await visit(alice,1440);
  const url=env.APP_ORIGIN+'/#'+new URLSearchParams({comparison,view:'dialogue',layout:'canvas',map:claim.mapId,node:claim.nodeId});
  const card=id=>page.locator('.dialogue-card[data-dialogue-entry="'+id+'"]');
  const branch=page.getByRole('navigation',{name:'Dialogue branch'});
  const step=id=>branch.locator('[data-branch-entry="'+id+'"]');
  const button=(host,name)=>host.getByRole('button',{name,exact:true});
  const focused=locator=>locator.evaluate(e=>e===document.activeElement);
  const panel=page.locator('.discussion-popover');
  const selected=async id=>{
    assert.equal(await card(id).getAttribute('aria-current'),'true');
    assert.equal(await step(id).getAttribute('aria-current'),'step');
    assert(await focused(card(id).locator('.dialogue-main')));
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('entry'),id==='claim'?null:id);
  };
  await page.goto(url);
  await card('claim').waitFor();
  // Tab across a card boundary. The controls must stay fixed as the camera pans.
  await card(last.id).locator('.dialogue-main').press('Shift+Tab');
  await page.keyboard.press('Tab');
  assert(await focused(card(last.id).locator('.dialogue-main')));
  assert(await page.locator('.dialogue-canvas').evaluate(surface=>{
    const box=document.activeElement.getBoundingClientRect(),bounds=surface.getBoundingClientRect();
    return !surface.scrollLeft&&!surface.scrollTop&&box.x>=bounds.x&&box.right<=bounds.right&&box.y>=bounds.y&&box.bottom<=bounds.bottom;
  }));
  await page.keyboard.press('Enter');
  assert(await focused(button(panel,'Close')));
  await page.keyboard.press('Enter');
  await selected(last.id);
  assert.deepEqual(await branch.locator('button').evaluateAll(els=>els.map(e=>e.dataset.branchEntry)),['claim',...chain.map(r=>r.id)]);
  assert.equal(await step(sibling.id).count(),0);
  assert.equal(await page.locator('.dialogue-branch-line').count(),chain.length);
  assert.match(await step(follow.id).textContent(),/Bob · v2 · Which trail should come first/);
  assert.match(await card(answer.id).locator('.dialogue-history-note').innerText(),/version 1.*version 2/);
  await step('claim').press('Enter');
  await selected('claim');
  await step(first.id).click();
  await selected(first.id);
  await button(card(first.id),/^Collapse/).press('Enter');
  assert(await focused(button(card(first.id),/^Expand/)));
  assert.equal(await card(last.id).count(),0);
  await step(last.id).press('Enter');
  await selected(last.id);
  await step(answer.id).press('Enter');
  await button(card(answer.id),'Full text').press('Enter');
  assert(await focused(button(card(answer.id),'Less text')));
  await button(card(answer.id),'Less text').press('Enter');
  assert(await focused(button(card(answer.id),'Full text')));
  await step(follow.id).press('Enter');
  await selected(follow.id);
  await button(page,'Back to comparison').click();
  await button(panel,'Open argument canvas').click();
  assert.equal(await step(follow.id).getAttribute('aria-current'),'step');
  await step(last.id).press('Enter');
  await selected(last.id);
  // Selecting another branch must remove the earlier way back.
  await button(card(sibling.id),'Details').press('Enter');
  await button(panel,'Close').press('Enter');
  await selected(sibling.id);
  assert.equal(await step(last.id).count(),0);
  await button(card(sibling.id),'Reply').press('Enter');
  const draft=page.locator('#interaction-comment');
  await draft.fill('I will check the park budget.');
  page.once('dialog',dialog=>dialog.dismiss());
  await step('claim').click();
  assert.equal(await draft.inputValue(),'I will check the park budget.');
  assert(await focused(draft));
  assert.equal(await step(sibling.id).getAttribute('aria-current'),'step');
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log('Desktop dialogue path, folded replies, focus, comparison return and unsaved draft protection passed.');
}finally{await browser.close();}
