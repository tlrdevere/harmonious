import assert from 'node:assert/strict';
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode,view} from './accounts.test.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {nodeAssessment} from '../dist/interaction-presentation.mjs';

// Two separate browser contexts use the real Worker API and one disposable
// store. Neither participant's actions require sharing a login or a draft.
const store=memoryStore();
const claim='Rotate the meeting time',evidence='Several members work night shifts';
async function shared(actor,titles){
  await seedActor(store,actor);
  const nodes=[];
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.name=actor.name+' on meeting access';map.visibility='shared';
    for(const title of titles){
      const node=addNode(ws,actor,title);
      Object.assign(node,{parent:title===evidence?'status':'action',kind:'position',summary:'',details:'',confidence:null});
      nodes.push({type:'node',mapId:map.id,nodeId:node.id});
    }
    synchronizeIdeas(ws,map);
  });
  return nodes;
}
const [mine]=await shared(alice,['Keep the same time each week']);
const [target,citation]=await shared(bob,[claim,evidence]);
const {comparisonThread:thread}=await startAccountComparison(store,alice.id,{aMapId:mine.mapId,bMapId:target.mapId});
const workspace=async(actor=alice)=>(await view(store,actor)).workspace;
const assessment=async()=>nodeAssessment(await workspace(),thread.id,target,alice.id);
const {browser,visit:session,writes,errors,env}=await dialogueBrowser(store);
const panel=p=>p.locator('.discussion-popover');
const button=(p,name)=>panel(p).getByRole('button',{name,exact:true});
const click=(p,name)=>button(p,name).click();
const field=p=>panel(p).locator('#interaction-comment');
const option=(p,id)=>panel(p).locator('input[name="interaction-option"][value="'+id+'"]');
const checks=p=>panel(p).locator('.understanding-review [data-check-id]');
const checkRow=(p,r)=>panel(p).locator('.understanding-review [data-check-id="'+r.id+'"]');
const has=async(locator,...phrases)=>{
  await locator.waitFor();
  const text=await locator.innerText();
  for(const phrase of phrases)assert(text.includes(phrase),`Missing “${phrase}” in “${text}”`);
};
const fit=async p=>assert(await panel(p).evaluate(el=>document.documentElement.scrollWidth<=innerWidth&&el.scrollWidth<=el.clientWidth+1),'The conversation must fit the phone.');
let visit=0;
const open=async(p,entry,layout='outline')=>{
  const route=new URLSearchParams({comparison:thread.id,layout,view:entry?'inquiry':'compare',...(entry?{entry:entry.id}:{})});
  await p.goto(env.APP_ORIGIN+'/?visit='+(++visit)+'#'+route);
  await p.locator(layout==='outline'?'#outline-comparison':'#compare-canvas').waitFor();
  if(entry)await panel(p).waitFor();
};
async function send(p,label,options,at=target){
  const count=writes.length;
  await click(p,label);
  await button(p,'Edit').waitFor();
  const messages=writes.slice(count).filter(c=>c.kind==='discussion');
  assert.equal(messages.length,1,'One submission must save one interaction.');
  const [change]=messages;
  const record=(await workspace()).discussions.find(r=>r.id===change.id);
  assert.deepEqual(record.target,at);
  assert.equal(record.comparisonId,thread.id);
  assert.deepEqual(record.interaction.options,options);
  return record;
}
const address=r=>({type:'entry',entryId:r.id});

try{
  const a=await session(alice,1440),b=await session(bob,320);
  await open(a,null,'canvas');
  const options=a.locator('.comparison-view-options>summary');
  await options.click();
  for(const side of ['a','b'])await a.locator('#compare-all-'+side).click();
  await options.click();
  const card=a.locator('#compare-canvas .node[data-node-id="'+target.nodeId+'"] .node-main');
  await card.press('Enter');
  await click(a,'Disagree');
  await send(a,'Record position',[]);
  const original=await assessment();
  assert.equal(original.state,'disagree');
  await click(a,'Close');
  await card.press('Enter');
  await click(a,'Ask a question');
  await click(a,'Check my understanding');
  assert(await field(a).evaluate(el=>el.required));
  await has(panel(a).locator('.interaction-context'),claim,bob.name);
  await click(a,'Send request');
  assert(await field(a).evaluate(el=>el.validity.valueMissing));
  assert.equal(writes.length,1);
  const initial='You want a different time every week to help night workers.';
  await field(a).fill(initial);
  const first=await send(a,'Send request',['understanding']);
  assert.equal(first.interaction.recipientId,bob.id);
  assert.equal(first.interaction.version,8);
  assert.equal(await button(a,'Respond').count(),0,'Only Bob can judge a restatement of his view.');

  // Find the actual incoming check on a phone, even with a separate
  // disagreement on that same node already in the inbox.
  await b.goto(env.APP_ORIGIN+'/#'+new URLSearchParams({map:target.mapId,layout:'outline'}));
  await b.locator('#activity-open').tap();
  const group=b.locator('.activity-group').filter({hasText:initial});
  await group.waitFor();
  if(!await group.evaluate(el=>el.open))await group.locator('summary').tap();
  await group.locator('.activity-item').filter({hasText:initial}).getByRole('button',{name:'Open activity'}).tap();
  await b.locator('#outline-comparison').waitFor();
  await button(b,'Respond').waitFor();
  assert.equal(new URLSearchParams(new URL(b.url()).hash.slice(1)).get('entry'),first.id);
  await has(panel(b),claim,initial,alice.name);
  await button(b,'Respond').tap();
  assert.deepEqual(await panel(b).locator('input[name="interaction-option"]').evaluateAll(rows=>rows.map(el=>el.value)),['accurate','partly_accurate','misunderstood','unsure']);
  await option(b,'partly_accurate').check();
  await button(b,'Send response').tap();
  assert(await field(b).evaluate(el=>el.validity.valueMissing));
  assert.equal(writes.length,2);
  const correction='I mean once a month, so each group can plan ahead.';
  await field(b).fill(correction);
  await button(b,'Use an existing node').tap();
  await panel(b).locator('.interaction-node-results [data-node-id="'+citation.nodeId+'"]').tap();
  await fit(b);
  const answer=await send(b,'Send response',['partly_accurate'],address(first));
  assert.deepEqual(answer.interaction.reference.target,citation);
  assert.equal(await button(b,'Check again').count(),0);
  await fit(b);

  // Reload that response. The second attempt must be an independent check
  // on the original worldview node, with no prior feedback preselected.
  await open(a,answer,'canvas');
  await has(checkRow(a,first),initial,correction,'Partly accurate');
  await click(a,'Check again');
  assert(await field(a).evaluate(el=>el.required));
  assert.equal(await field(a).inputValue(),'');
  await has(panel(a).locator('.interaction-context'),claim,bob.name);
  const revised='You mean one change each month so everyone can plan ahead.';
  await field(a).fill(revised);
  const second=await send(a,'Send request',['understanding']);
  assert.notEqual(first.id,second.id);
  await open(b,second);
  await has(checkRow(b,second),revised,'Waiting for a response');
  await click(b,'Respond');
  await option(b,'accurate').check();
  const confirmed=await send(b,'Send response',['accurate'],address(second));
  assert.equal(confirmed.body,'');
  await fit(b);
  await open(a,first);
  await a.reload();
  await has(checkRow(a,second),revised,'That captures my view');
  await has(checkRow(a,first),initial,correction,'Partly accurate');
  assert.deepEqual(await checks(a).evaluateAll(rows=>rows.map(r=>r.dataset.checkId)),[first.id,second.id]);
  assert.deepEqual(await assessment(),original,'Understanding a view must never turn disagreement into agreement.');
  assert.equal((await workspace()).maps.find(m=>m.id===target.mapId).nodes.filter(n=>n.parent!==null).length,2);

  // A stale phone response must stay a draft after Alice edits the
  // restatement. The earlier correction does not attest to the new text.
  await open(b,first);
  await click(b,'Respond');
  await option(b,'unsure').check();
  const draft='I would need to look up our agreed schedule.';
  await field(b).fill(draft);
  await click(a,'Edit');
  const edited='Did you mean switching at the end of the month?';
  await field(a).fill(edited);
  const changed=await send(a,'Save changes',['understanding']);
  assert.equal(changed.id,first.id);
  assert.equal(changed.version,first.version+1);
  await has(checkRow(a,first),edited,'Earlier wording');
  assert(!(await checkRow(a,first).innerText()).includes(correction));
  await has(panel(a).locator('.discussion-list-item[data-entry="'+answer.id+'"]'),'Earlier wording');
  const before=writes.length;
  await click(b,'Send response');
  await panel(b).getByRole('alert').waitFor();
  assert.equal(await field(b).inputValue(),draft);
  assert.equal(writes.length,before);
  b.once('dialog',dialog=>dialog.accept());
  await click(b,'Close');

  await open(b,confirmed);
  b.once('dialog',dialog=>dialog.accept());
  const withdrawal=b.waitForResponse(res=>res.request().method()==='PUT'&&res.url().endsWith('/api/workspace'));
  await click(b,'Withdraw');
  assert((await withdrawal).ok());
  assert.equal((await workspace()).discussions.find(r=>r.id===confirmed.id).status,'withdrawn');
  await open(a,second);
  await has(checkRow(a,second),revised,'Waiting for a response');
  assert(!(await checkRow(a,second).innerText()).includes('That captures my view'));

  // A regular question remains multi-select, and can be answered with a
  // new shared node even after several checks on this same claim.
  await click(a,'Close');
  const node=a.locator('#outline-comparison .outline-node-card[data-node-id="'+target.nodeId+'"]');
  await node.getByRole('button',{name:/^Actions for /}).click();
  await click(a,'Request explanation');
  await option(a,'example').check();
  await option(a,'understanding').check();
  assert(!await option(a,'example').isChecked());
  assert(await field(a).evaluate(el=>el.required));
  await option(a,'exception').check();
  assert(!await option(a,'understanding').isChecked());
  assert(!await field(a).evaluate(el=>el.required));
  await option(a,'example').check();
  const question=await send(a,'Send request',['example','exception']);
  await open(b,question);
  await has(panel(b),'A concrete example','An exception');
  assert.equal(await checks(b).count(),0);
  await click(b,'Respond');
  await option(b,'answer').check();
  await click(b,'Create a node in my map');
  const title='Keep the same time during exam weeks';
  await panel(b).locator('#interaction-new-title').fill(title);
  await fit(b);
  const example=await send(b,'Send response and add shared node',['answer'],address(question));
  const ref=example.interaction.reference;
  assert.equal(ref.snapshot.label,title);
  assert.equal(ref.target.mapId,target.mapId);
  assert((await workspace()).maps.find(m=>m.id===target.mapId).nodes.some(n=>n.id===ref.target.nodeId&&n.title===title));
  assert.deepEqual(await assessment(),original);
  await click(a,'Close');
  await node.getByRole('button',{name:/^Actions for /}).click();
  await click(a,'Request reason');
  await option(a,'assumption').check();
  await option(a,'change_mind').check();
  const reason=await send(a,'Send request',['assumption','change_mind']);
  await has(panel(a),'Underlying assumption','What would change your mind?');
  assert.equal(reason.interaction.version,8);
  // A private comparison cannot solicit a response yet. It must display
  // the audience and cannot imply that another person received a check.
  await edit(store,alice,ws=>{ws.maps.find(m=>m.id===mine.mapId).visibility='private';});
  await open(a,second);
  await has(checkRow(a,second),'Only you can see this check');
  assert(!(await checkRow(a,second).innerText()).includes('Waiting for a response'));
  await click(a,'Check again');
  await field(a).fill('A privately saved restatement');
  const privateCheck=await send(a,'Save for myself',['understanding']);
  await has(checkRow(a,privateCheck),'Only you can see this check');
  assert(!(await workspace(bob)).discussions.some(r=>r.id===privateCheck.id));
  await edit(store,alice,ws=>{ws.maps.find(m=>m.id===mine.mapId).visibility='shared';});
  assert((await workspace(bob)).discussions.some(r=>r.id===privateCheck.id));

  // An open review must lose all its excerpts on loss of source access.
  await open(a,second);
  await has(checkRow(a,second),revised);
  await edit(store,bob,ws=>{ws.maps.find(m=>m.id===target.mapId).visibility='private';});
  await a.getByRole('button',{name:'Refresh',exact:true}).click();
  await a.locator('.outline-comparison-notice').filter({hasText:'no longer available'}).waitFor();
  assert.equal(await checks(a).count(),0);
  const visible=await a.locator('body').innerText();
  for(const text of [claim,initial,correction,revised,edited])assert(!visible.includes(text));
  assert.deepEqual(errors,[]);
  console.log('Inquiry checks passed from desktop Compare to phone Activity, correction and a second check, unchanged disagreement, edits and withdrawal, existing and new response nodes.');
}catch(error){
  for(const context of browser.contexts())for(const page of context.pages()){
    console.error(page.url(),(await page.locator('body').innerText()).slice(-1800));
  }
  console.error(errors);
  throw error;
}finally{await browser.close();}
