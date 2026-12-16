import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI,startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode,view} from './accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT));
const store=memoryStore(),assets=await clientAssets();
const casey={id:'33333333-3333-4333-8333-333333333333',name:'Casey'};
const sharedMap=async(actor,name,...titles)=>{
  await seedActor(store,actor);
  const targets=[];
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.name=name;map.visibility='shared';
    for(const title of titles){
      const node=addNode(ws,actor,title);
      Object.assign(node,{parent:'status',kind:'position',summary:'',details:'',confidence:null});
      targets.push({type:'node',mapId:map.id,nodeId:node.id});
    }
    synchronizeIdeas(ws,map);
  });
  return targets;
};
const claim='Give morning buses priority at crossings',schedule='East station timetable';
const [sameTitle]=await sharedMap(alice,'Morning travel',claim);
const [topic,cited]=await sharedMap(bob,'City transit',claim,'Buses wait through two green lights');
const [timetable]=await sharedMap(casey,'Station reports',schedule);
const edge={type:'edge',mapId:topic.mapId,edgeId:crypto.randomUUID()};
await edit(store,bob,ws=>{
  const map=ws.maps.find(m=>m.id===topic.mapId);
  map.relations.push({id:edge.edgeId,type:'reason',from:cited.nodeId,to:topic.nodeId,note:'Morning bus delays at crossings'});
  map.revision++;
  synchronizeIdeas(ws,map);
});
const compare=async(actor,target)=>(await startAccountComparison(store,actor.id,{aMapId:target.mapId,bMapId:topic.mapId})).comparisonThread;
let otherBobMap;
await edit(store,bob,ws=>{otherBobMap=createOwnedMap(ws,{name:'Private travel notes',ownerId:bob.id});otherBobMap.visibility='private';});
const empty=await compare(bob,{mapId:otherBobMap.id});
const thread=await compare(alice,sameTitle),other=await compare(casey,timetable);
const post=async(actor,target,mode,action,body,{options=[],reference=null,comparisonId=thread.id}={})=>{
  let entry;
  await edit(store,actor,ws=>{
    entry=makeDiscussion(ws,{kind:'interaction',comparisonId,target,action,body,interaction:{mode,options,reference}},actor.id);
    ws.discussions.push(entry);
  });
  return entry;
};
// Bob can read both exchanges about exactly the same node. They must never
// be merged, even when he searches by the node's current title.
const separate=await post(casey,topic,'inquiry','request_reason','How about night service?',{comparisonId:other.id});
const edgeQuestion=await post(alice,edge,'inquiry','request_explanation','How does waiting establish priority?');
const edgeDispute=await post(alice,edge,'argument','dispute','Long waits might suggest a different route.',{options:['reasoning']});
const withdrawn=await post(alice,topic,'inquiry','request_reason','Can you describe your earlier remark?');
await edit(store,alice,ws=>{
  const old=ws.discussions.find(d=>d.id===withdrawn.id);
  ws.discussions=ws.discussions.map(r=>r.id===old.id?makeDiscussion(ws,{...old,status:'withdrawn'},alice.id,old):r);
});
const position=await post(bob,sameTitle,'compare','endorse','This fits my experience.',{options:['already_hold']});
const weekend=await post(alice,topic,'inquiry','request_explanation','Does this apply on Sundays?',{reference:timetable});
const dispute=await post(alice,topic,'argument','dispute','Would this delay people walking to school?',{options:['consequences']});
const question=await post(alice,topic,'inquiry','request_reason','Why should buses get priority?');
const answer=await post(bob,{type:'entry',entryId:question.id},'inquiry','respond','I see a queue every morning at East station.',{options:['answer'],reference:cited});
assert((await view(store,bob)).workspace.discussions.some(r=>r.id===separate.id));

const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const auth={identify:async()=>({actor:bob,cookies:[]})};
const errors=[],writes=[];
let pauseRefresh;
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'msedge'});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    if(req.method()!=='GET'&&['/api/workspace','/api/activity/read','/api/activity/mute','/api/comparisons'].includes(url.pathname))writes.push(url.pathname);
    if(pauseRefresh&&url.pathname==='/api/workspace'&&req.method()==='GET'){
      const pause=pauseRefresh;pauseRefresh=null;await pause;
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    if(!response.ok)errors.push([url.pathname,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  const pop=page.locator('.discussion-popover'),overview=pop.locator('.conversation-overview');
  const group=t=>overview.locator('.conversation-group[data-map-id="'+t.mapId+'"][data-node-id="'+t.nodeId+'"]');
  const connection=overview.locator('.conversation-group[data-map-id="'+edge.mapId+'"][data-edge-id="'+edge.edgeId+'"]');
  const row=(r,host=overview)=>host.locator('button[data-entry="'+r.id+'"]');
  const search=overview.getByRole('searchbox',{name:'Search conversations'});
  const modeFilter=overview.getByRole('combobox',{name:'Conversation mode'});
  const button=name=>pop.getByRole('button',{name,exact:true});
  const conversations=page.getByRole('button',{name:'Conversations',exact:true});
  const shortcut=pair=>page.locator('#library-results [data-comparison="'+pair.id+'"] .library-conversations');
  const currentPair=()=>new URLSearchParams(new URL(page.url()).hash.slice(1)).get('comparison');
  const attached=target=>page.locator('#outline-comparison .outline-node-card[data-map-id="'+target.mapId+'"][data-node-id="'+target.nodeId+'"] .outline-conversations');
  const checkFocus=async locator=>{
    await page.waitForFunction(()=>{
      const active=document.activeElement,box=active.getBoundingClientRect();
      return active.matches('button')&&box.top>=0&&box.bottom<=innerHeight&&box.height>0;
    });
    assert(await locator.evaluate(el=>el===document.activeElement),'The originating control must regain keyboard focus.');
  };
  const focused=async locator=>assert(await locator.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return document.activeElement===el&&box.top>=0&&box.bottom<=innerHeight;
  }),'The active field must be in view.');
  const keyboardReply=async origin=>{
    const describedBy=el=>el.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id).textContent).join(' ');
    assert.match(await row(question).evaluate(describedBy),/Bob · City transit/);
    await row(question).press('Enter');
    await button('Respond').press('Enter');
    await checkFocus(button('Close'));
    await pop.getByRole('heading',{name:'Respond',level:2}).waitFor();
    const target=await pop.getByRole('group',{name:'Your response'}).evaluate(describedBy);
    for(const text of [claim,'Replying to Alice',question.body])assert(target.includes(text));
    await page.keyboard.press('Tab');
    const answer=pop.getByRole('radio',{name:'Answer'});
    await focused(answer);
    await button('Use an existing node').press('Enter');
    await focused(pop.getByRole('searchbox',{name:'Find a node'}));
    await page.keyboard.press('Escape');
    await checkFocus(button('Use an existing node'));
    // Submitting without an outcome must keep the editor and its Tab order.
    await button('Send response').press('Enter');
    const error=pop.getByRole('alert').filter({hasText:'Choose one response outcome.'});
    await error.waitFor();await focused(error);
    await page.keyboard.press('Tab');await focused(answer);
    page.once('dialog',dialog=>dialog.accept());await page.keyboard.press('Escape');
    await checkFocus(origin);
  };
  const assertMode=async mode=>assert.equal(await page.locator('#reasoning-'+mode+'-mode').getAttribute('aria-pressed'),'true');
  const noOverflow=async()=>assert(await pop.evaluate(el=>document.documentElement.scrollWidth<=innerWidth&&el.scrollWidth<=el.clientWidth),'Conversation content must fit without sideways scrolling.');
  const visit=async(layout,view)=>{
    await page.goto('about:blank');
    await page.goto(env.APP_ORIGIN+'/#'+new URLSearchParams({comparison:thread.id,layout,view}));
    await conversations.waitFor();await assertMode(view);
    await conversations.click();await overview.waitFor();
  };
  const checkGroups=async()=>{
    await group(topic).waitFor();
    assert.equal(await overview.locator('.conversation-group').count(),3,'A citation and a reply do not start new groups.');
    for(const [target,labels] of [[topic,[claim,'Bob','City transit']],[sameTitle,[claim,'Alice','Morning travel']]]){
      const text=await group(target).innerText();
      for(const label of labels)assert(text.includes(label),text);
    }
    for(const r of [question,answer,dispute,weekend])assert.equal(await row(r,group(topic)).count(),1);
    assert.equal(await row(position,group(sameTitle)).count(),1);
    for(const r of [edgeQuestion,edgeDispute])assert.equal(await row(r,connection).count(),1);
    assert.equal(await row(withdrawn).count(),0);
    assert.equal(await row(separate).count(),0);
    assert(!(await overview.innerText()).includes(separate.body));
  };
  // Both Library entry points must mount the chosen comparison before
  // opening the overview. An empty pair has no inherited results or filters.
  await page.goto(env.APP_ORIGIN+'/#library=maps&home=1&layout=outline');
  await shortcut(thread).tap();await checkGroups();await checkFocus(button('Close'));
  assert.equal(currentPair(),thread.id);
  await search.fill('queue');await modeFilter.selectOption('inquiry');
  await page.locator('#comparison-library').tap();
  await shortcut(other).tap();await row(separate).waitFor();
  assert.equal(currentPair(),other.id);assert.equal(await search.inputValue(),'');
  assert.equal(await modeFilter.inputValue(),'');assert.equal(await row(question).count(),0);
  await page.locator('#comparison-library').tap();await shortcut(empty).tap();
  await overview.getByText(/No conversations yet/).waitFor();
  assert.equal(currentPair(),empty.id);assert.equal(await overview.locator('[data-entry]').count(),0);
  await button('Close').tap();await checkFocus(conversations);
  await page.locator('#comparison-library').tap();

  // A delayed access check cannot take over a later search in the Library.
  let release;
  pauseRefresh=new Promise(resolve=>{release=resolve;});
  const requested=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/workspace'&&r.method()==='GET');
  await shortcut(thread).tap();await requested;
  await page.locator('#library-search').fill('Station reports');
  const selected=await shortcut(other).elementHandle();
  release();await selected.waitForElementState('hidden');
  await shortcut(other).waitFor();
  assert.equal(currentPair(),null);assert.equal(await page.locator('#library-search').inputValue(),'Station reports');
  await page.locator('#library-search').fill('');
  await shortcut(thread).tap();await overview.waitFor();
  await checkGroups();await noOverflow();
  await button('Close').tap();
  assert.equal(await attached(topic).innerText(),'3 conversations');
  assert.equal(await attached(sameTitle).innerText(),'1 conversation');
  assert.equal(await attached(cited).count(),0,'Mentioning a node in an answer must not move the conversation to that node.');
  await page.setViewportSize({width:320,height:640});
  const sameClaimActions=page.locator('#outline-comparison').getByRole('button',{name:/^Actions for Give morning buses priority at crossings .*Alice/});
  await sameClaimActions.press('Enter');await checkFocus(button('Close'));
  await page.keyboard.press('Escape');await checkFocus(sameClaimActions);
  assert((await attached(topic).getAttribute('aria-label')).includes('Bob · City transit'));
  await attached(topic).press('Enter');await keyboardReply(attached(topic));
  await page.locator('#reasoning-compare-mode').press('Enter');
  await page.setViewportSize({width:390,height:844});
  await attached(topic).tap();
  assert.equal(await overview.locator('.conversation-group').count(),1);
  for(const r of [question,answer,dispute,weekend])assert.equal(await row(r,group(topic)).count(),1);
  await button('Close').tap();await checkFocus(attached(topic));
  await attached(topic).tap();
  await button('All conversations').tap();await checkGroups();
  await button('Close').tap();
  await page.locator('#outline-comparison [data-outline-connections] summary').tap();
  await page.locator('#outline-comparison .outline-connection .outline-conversations').tap();
  assert.equal(await overview.locator('.conversation-group').count(),1);
  assert.equal(await row(edgeDispute,connection).count(),1);
  assert.equal(await button('Withdrawn interactions').count(),0,'Withdrawals on a different node must stay out of this list.');
  await button('All conversations').tap();
  await search.fill('night service');
  assert.equal(await overview.locator('.conversation-group').count(),0);
  await search.fill('');
  await modeFilter.selectOption('inquiry');
  await assertMode('compare');
  assert.equal(await row(position).count(),0);
  assert.equal(await row(dispute).count(),0);
  await search.fill('queue');
  assert.equal(await overview.locator('.conversation-group').count(),1);
  assert.equal(await row(dispute).count(),0);
  await row(answer).tap();await button('Back to conversations').waitFor();
  await assertMode('inquiry');
  for(const text of [claim,question.body,answer.body])assert((await pop.innerText()).includes(text));
  await button('Show referenced node').tap();
  const back=page.getByRole('button',{name:'Back to conversation',exact:true});
  await back.waitFor();
  assert.equal(new URL(page.url()).hash.includes('queue'),false);
  assert.equal(await page.evaluate(()=>JSON.stringify(history.state).includes('queue')),false,'Keep personal search terms out of browser history.');
  assert.equal(await page.locator('#outline-source .outline-node.selected').getAttribute('data-node-id'),cited.nodeId);
  await back.tap();await button('Back to conversations').waitFor();
  await assertMode('inquiry');
  assert((await pop.innerText()).includes(answer.body));
  await button('Back to conversations').tap();await overview.waitFor();
  assert.equal(await search.inputValue(),'queue');
  assert.equal(await modeFilter.inputValue(),'inquiry');
  await checkFocus(row(answer));
  await search.fill('');await modeFilter.selectOption('');
  await page.setViewportSize({width:320,height:640});
  await checkGroups();await noOverflow();
  await row(dispute).tap();await button('Back to conversations').waitFor();
  await assertMode('argument');
  assert((await pop.innerText()).includes(dispute.body));
  await noOverflow();

  // A question is still discoverable from Argument. Refusing to discard an
  // unfinished answer must keep the answer and its addressed question.
  await conversations.tap();await row(weekend).tap();await assertMode('inquiry');
  await button('Respond').tap();
  const comment=pop.locator('#interaction-comment'),draft='I will check the Sunday schedule.';
  await comment.fill(draft);
  page.once('dialog',dialog=>dialog.dismiss());await conversations.tap();
  assert.equal(await comment.inputValue(),draft);
  assert((await pop.innerText()).includes(weekend.body));
  page.once('dialog',dialog=>dialog.accept());await conversations.tap();
  await search.fill('Sundays');await row(weekend).waitFor();

  // Casey makes the cited node private while the list is open. A refreshed
  // list must not disclose the question or match the withdrawn citation.
  await edit(store,casey,ws=>{ws.maps.find(m=>m.id===timetable.mapId).visibility='private';});
  const refreshed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/workspace'&&r.request().method()==='GET');
  await page.getByRole('button',{name:'Refresh',exact:true}).tap();await refreshed;
  await row(weekend).waitFor({state:'detached'});
  assert(!(await pop.textContent()).includes(weekend.body));
  await conversations.tap();await search.fill(schedule);
  assert.equal(await overview.locator('.conversation-group').count(),0);
  await search.fill('');await row(question).waitFor();
  assert.equal(await row(weekend).count(),0);
  assert.equal(await attached(topic).innerText(),'2 conversations');

  await page.setViewportSize({width:1280,height:900});
  await page.goto(env.APP_ORIGIN+'/#library=comparisons&layout=canvas');
  await shortcut(thread).waitFor();await shortcut(thread).focus();await page.keyboard.press('Enter');
  await page.waitForURL(url=>new URLSearchParams(url.hash.slice(1)).get('comparison')===thread.id);
  await row(question).waitFor();await checkFocus(button('Close'));
  assert.equal(currentPair(),thread.id);
  await keyboardReply(conversations);
  for(const side of ['a','b'])await page.locator('#compare-all-'+side).evaluate(el=>el.click());
  const canvasNode=page.locator('#compare-canvas .node[data-node-id="'+sameTitle.nodeId+'"] .node-main');
  await canvasNode.press('Enter');await checkFocus(button('Close'));
  await page.keyboard.press('Escape');await checkFocus(canvasNode);
  await visit('canvas','inquiry');
  await row(position).click();await button('Back to conversations').waitFor();
  await assertMode('compare');
  assert((await pop.innerText()).includes(position.body));
  await button('Back to conversations').click();await row(dispute).click();
  await assertMode('argument');
  assert((await pop.innerText()).includes(dispute.body));
  await conversations.click();
  await row(edgeQuestion,connection).click();await assertMode('inquiry');
  assert((await pop.innerText()).includes(edgeQuestion.body));
  await button('Back to conversations').click();await row(edgeDispute,connection).click();
  await assertMode('argument');
  assert((await pop.innerText()).includes(edgeDispute.body));
  await button('Back to conversations').click();await button('Withdrawn interactions').click();
  await row(withdrawn).click();await assertMode('inquiry');
  assert((await pop.innerText()).includes(withdrawn.body));
  await button('Back to conversations').click();
  assert.equal(await row(withdrawn).count(),1);
  assert.equal(await row(question).count(),0);

  // Tapping an older answer at the bottom of a long list used to leave the
  // new detail several screens above the viewport. Keep its return path too.
  await edit(store,bob,ws=>{
    for(let i=1;i<=21;i++){
      const record=makeDiscussion(ws,{kind:'interaction',comparisonId:thread.id,action:'respond',
        target:{type:'entry',entryId:question.id},body:'Morning delay observation '+i,
        interaction:{mode:'inquiry',options:['answer'],reference:cited}},bob.id);
      ws.discussions.push(record);
    }
  });
  await page.setViewportSize({width:390,height:844});await visit('outline','compare');
  await search.fill('priority');await row(question).tap();
  const responses=pop.locator('.discussion-list-item[data-entry]');
  assert.equal(await responses.count(),22);
  const late=responses.nth(20),lateId=await late.getAttribute('data-entry');
  await late.tap();
  await page.waitForFunction(()=>{
    const box=document.querySelector('.discussion-popover .interaction-context')?.getBoundingClientRect();
    return box&&box.top>=0&&box.bottom<=innerHeight;
  });
  assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('entry'),lateId);
  const priorLink=await button('Back to conversations').elementHandle();
  await page.getByRole('button',{name:'Refresh',exact:true}).tap();
  await priorLink.waitForElementState('hidden');
  await button('Back to Request reason').tap();await button('Back to conversations').tap();
  assert.equal(await search.inputValue(),'priority');await checkFocus(row(question));

  // A previously rendered shortcut must not reveal stale content when
  // the other participant withdraws the source before it is activated.
  await page.locator('#comparison-library').tap();await shortcut(thread).waitFor();
  await edit(store,alice,ws=>{ws.maps.find(m=>m.id===sameTitle.mapId).visibility='private';});
  await shortcut(thread).tap();
  await page.locator('#workspace-message').filter({hasText:'unavailable'}).waitFor();
  assert.equal(currentPair(),null);assert.equal(await overview.isVisible(),false);
  assert.equal(await shortcut(thread).count(),0);
  assert.deepEqual(writes,[],'Browsing conversations must not mark Activity read, change mutes or edit maps.');
  assert.deepEqual(errors,[]);
  console.log('Conversation overview passed for original claims, comparison scope, cross-mode search, citation and long-list returns, privacy, draft guards, Activity and narrow layout.');
}finally{await browser.close();}
