import assert from 'node:assert/strict';
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode,view} from './accounts.test.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

// A real two-person comparison with two almost simultaneous replies by the
// same person. Keep all requests inside the disposable account fixture.
const store=memoryStore(),nodes={};
for(const actor of [alice,bob]){
  await seedActor(store,actor);
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.visibility='shared';map.name=actor.name+' on neighbourhood libraries';
    const node=addNode(ws,actor,actor===alice?'Keep the library open later':'Library visitor survey');
    node.parent=actor===alice?'action':'status';node.kind='position';
    nodes[actor.name]={type:'node',mapId:map.id,nodeId:node.id};
    synchronizeIdeas(ws,map);
  });
}
const {comparisonThread:thread}=await startAccountComparison(store,alice.id,{aMapId:nodes.Alice.mapId,bMapId:nodes.Bob.mapId});
const records=async()=>(await view(store,alice)).workspace.discussions;
const seed=async(actor,action,target,body,interaction)=>{
  let record;
  await edit(store,actor,ws=>{
    record=makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action,target,body,interaction:{mode:'argument',...interaction}},actor.id);
    ws.discussions.push(record);
  });
  return record;
};
const dispute=await seed(bob,'dispute',nodes.Alice,'Have we asked people who work evenings?',{options:['factual_basis']});
const replyTo={entryId:dispute.id,version:dispute.version},root={type:'entry',entryId:dispute.id};
const first=await seed(alice,'respond',root,'The first survey only reached daytime visitors.',{options:['reply'],replyTo,reference:nodes.Bob});
const second=await seed(alice,'respond',root,'We could ask evening staff at the hospital.',{options:['reply'],replyTo});
const older=await seed(alice,'respond',root,'Previous survey notes '+'a'.repeat(1400),{options:['reply']});
const {visit,browser,env,errors,writes}=await dialogueBrowser(store);
const url=entry=>env.APP_ORIGIN+'/#'+new URLSearchParams({comparison:thread.id,layout:'outline',view:'dialogue',map:nodes.Alice.mapId,node:nodes.Alice.nodeId,entry:entry.id});
const entry=(p,r)=>p.locator('#outline-comparison .outline-dialogue-entry[data-entry-id="'+r.id+'"]');
const panel=p=>p.locator('#outline-comparison .discussion-popover');
const button=(host,name)=>host.getByRole('button',{name,exact:true});
const close=p=>button(panel(p),'Close').press('Enter');
const parent=(p,r)=>entry(p,r).locator('.outline-reply-target');
const focused=async element=>{
  await element.waitFor();
  const {focused,visible}=await element.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return {focused:el===document.activeElement,visible:box.top>=-1&&box.bottom<=innerHeight+1&&box.height>0};
  });
  assert(focused&&visible,'Expected keyboard focus in view on '+await element.innerText());
};
const noOverflow=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
const current=async(page,r)=>{
  await entry(page,r).waitFor();
  assert.equal(await entry(page,r).getAttribute('aria-current'),'true');
  const params=new URLSearchParams(new URL(page.url()).hash.slice(1));
  for(const [key,value] of Object.entries({entry:r.id,layout:'outline',view:'dialogue',node:nodes.Alice.nodeId}))assert.equal(params.get(key),value);
};
const reply=async(p,to,body)=>{
  await button(entry(p,to),'Reply').press('Enter');
  const field=panel(p).locator('#interaction-comment');
  await field.fill(body);
  await button(panel(p),'Send reply').press('Enter');
  await button(panel(p),'Edit').waitFor();
  await close(p);
  const saved=(await records()).find(r=>r.body===body);
  assert.deepEqual(saved.interaction.replyTo,{entryId:to.id,version:to.version});
  return saved;
};
try{
  const phone=await visit(bob,390),desktop=await visit(alice,1300);
  // A copied link opens on the requested reply. Activity and a restored
  // citation also have to find it when no Outline control opened the panel.
  await phone.goto(url(first));
  await current(phone,first);
  await focused(button(entry(phone,first),'Details'));
  await phone.goto(env.APP_ORIGIN+'/#library=maps&layout=outline');
  const openActivity=async record=>{
    await phone.locator('#activity-open').tap();
    const activity=phone.locator('#activity-dialog');
    const event=activity.locator('.activity-item').filter({hasText:record.body});
    await event.waitFor({state:'attached'});
    const group=event.locator('..');
    if(!await group.evaluate(el=>el.open))await group.locator('summary').tap();
    await button(event,'Open activity').press('Enter');
    await activity.waitFor({state:'hidden'});
    await current(phone,record);
  };
  await openActivity(first);
  await close(phone);
  await focused(button(entry(phone,first),'Details'));
  await button(entry(phone,first),'Details').tap();
  await button(panel(phone),'Show referenced node').tap();
  const back=button(phone,'Back to conversation');
  await back.waitFor();
  await phone.reload();
  await back.tap();
  await button(panel(phone),'Show referenced node').waitFor();
  await current(phone,first);
  await close(phone);
  await focused(button(entry(phone,first),'Details'));
  // Jump out of the first message's details into the second while
  // reading the same dialogue. The old return control is still on screen.
  await button(entry(phone,first),'Details').tap();
  await openActivity(second);
  await close(phone);
  await focused(button(entry(phone,second),'Details'));

  const a=await reply(phone,first,'Could we repeat the survey after the library closes?');
  const b=await reply(phone,second,'Can we include the cleaning crew too?');
  for(const [child,target] of [[a,first],[b,second]]){
    assert.equal(await parent(phone,child).locator('.outline-parent-excerpt').innerText(),target.body);
    await parent(phone,child).press('Enter');
    await current(phone,target);
    assert((await panel(phone).innerText()).includes(target.body));
    await close(phone);
    await focused(parent(phone,child));
  }
  await noOverflow(phone);
  await desktop.goto(url(b));
  await current(desktop,b);
  await focused(button(entry(desktop,b),'Details'));
  const nested=await reply(desktop,b,'Yes. Let’s ask both shifts.');
  assert.equal(await parent(desktop,nested).locator('.outline-parent-excerpt').innerText(),b.body);

  // Preserve the addressed version after edits. Never substitute a different
  // message, expose withdrawn text in a new quote, or guess a legacy target.
  await edit(store,alice,ws=>{
    ws.discussions=ws.discussions.map(r=>{
      if(r.id===first.id)return makeDiscussion(ws,{...r,body:'The second survey ran all evening.',interaction:{...r.interaction,reference:nodes.Bob}},alice.id,r);
      if(r.id===second.id)return makeDiscussion(ws,{...r,status:'withdrawn'},alice.id,r);
      return r;
    });
  });
  await phone.goto(url(a));
  await phone.reload();
  await current(phone,a);
  await focused(button(entry(phone,a),'Details'));
  assert.equal(await parent(phone,a).locator('.outline-parent-excerpt').innerText(),first.body);
  assert.match(await parent(phone,a).innerText(),/Edited since this reply/);
  assert.match(await parent(phone,b).innerText(),/Withdrawn/);
  assert.equal(await parent(phone,b).locator('.outline-parent-excerpt').count(),0);
  await phone.setViewportSize({width:320,height:680});
  await noOverflow(phone);
  await parent(phone,a).press('Enter');
  assert.match(await panel(phone).innerText(),/The second survey ran all evening/);
  await phone.keyboard.press('Escape');
  await focused(parent(phone,a));
  await button(phone,'Chronological log').press('Enter');
  await close(phone);
  await focused(button(phone,'Chronological log'));
  await button(phone,'Back to comparison').press('Enter');
  await close(phone);
  await focused(button(phone.locator('#outline-comparison [data-node-id="'+nodes.Alice.nodeId+'"]'),'Open dialogue'));

  await phone.goto(url(older));
  await current(phone,older);
  await focused(entry(phone,older).locator('h3'));
  assert.match(await entry(phone,older).innerText(),/no specific reply target recorded/);
  assert.equal(await parent(phone,older).locator('.outline-parent-excerpt').count(),0);
  await noOverflow(phone);
  assert.equal(writes.length,3);
  assert.deepEqual(errors,[]);
  console.log('Verified Outline reply targets, versions, citations, Activity and keyboard return across phone and desktop.');
}finally{await browser.close();}
