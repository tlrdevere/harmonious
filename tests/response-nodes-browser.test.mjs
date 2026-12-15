import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI,startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode,view} from './accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT));
const store=memoryStore(),assets=await clientAssets(),writes=[],errors=[];
const reader={id:'33333333-3333-4333-8333-333333333333',name:'Casey'};
for(const actor of [alice,bob,reader])await seedActor(store,actor);
const shared=async(actor,name,fill)=>edit(store,actor,ws=>{
  const map=ws.maps.find(m=>m.ownerId===actor.id);
  map.name=name;map.visibility='shared';
  fill((title,parent='status')=>{
    const node=addNode(ws,actor,title);
    Object.assign(node,{parent,kind:'position',summary:'',details:'',confidence:null});
    return node;
  });
  synchronizeIdeas(ws,map);
});
const duplicate='Crossing delays',claimTitle='Give morning buses priority at crossings';
let claim,west,east,other,log;
await shared(alice,'Morning travel',add=>{other=add(duplicate);});
await shared(reader,'Daily observations',add=>{log=add('East station timetable');});
await shared(bob,'City transit',add=>{
  claim=add(claimTitle,'action');
  for(let i=1;i<=24;i++)add('Route '+i);
  west=add(duplicate,add('West station').id);
  east=add(duplicate,add('East station').id);
});
await edit(store,bob,ws=>{
  const privateMap=createOwnedMap(ws,{name:'Private plans',ownerId:bob.id});
  privateMap.visibility='private';
  privateMap.nodes.push({id:'private-note',title:'Confidential crossing delays',parent:'status',kind:'position',structuralType:'nesting',summary:'',details:'',sourceTitle:'',sourceUrl:'',timeScope:'present',confidence:null});
  synchronizeIdeas(ws,privateMap);
});
const workspace=async(actor=bob)=>(await view(store,actor)).workspace;
const sharedMap=async actor=>(await workspace(actor)).maps.find(m=>m.name==='City transit');
const before=await sharedMap(),originMap=(await workspace()).maps.find(m=>m.ownerId===alice.id);
const {comparisonThread:thread}=await startAccountComparison(store,alice.id,{aMapId:originMap.id,bMapId:before.id});
const target={type:'node',mapId:before.id,nodeId:claim.id};
const requests=[];
// Two questions about the same node. Answering the second must keep its own
// request ID even when the user creates an additional node to cite.
await edit(store,alice,ws=>{
  for(const [action,body] of [['request_explanation','Which crossing do you mean?'],['request_reason','Why should buses get priority?']]){
    const reference=action==='request_explanation'?{type:'node',mapId:originMap.id,nodeId:other.id}:null;
    const request=makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action,target,body,interaction:{mode:'inquiry',options:[],reference}},alice.id);
    ws.discussions.push(request);requests.push(request);
  }
});

const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const auth={identify:async()=>({actor:bob,cookies:[]})};
let loseAcknowledgement=false;
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'msedge'});
try{
  const page=await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce',isMobile:true,hasTouch:true});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  // Intercept every URL. Run the real account API against disposable records.
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    if(!response.ok)errors.push([url.pathname,response.status]);
    if(response.ok&&url.pathname==='/api/workspace'&&req.method()==='PUT'){
      writes.push(req.postDataJSON().changes.map(c=>c.kind).sort());
      if(loseAcknowledgement){
        loseAcknowledgement=false;
        return route.fulfill({status:503,json:{error:'The test acknowledgement was lost.'}});
      }
    }
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  const pop=page.locator('.discussion-popover'),button=name=>pop.getByRole('button',{name,exact:true});
  const send=()=>button('Send response').tap(),saved=()=>button('Edit').waitFor();
  const noOverflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'The response must fit in the phone viewport.');
  const includes=async (element,...labels)=>{
    await element.waitFor();
    const actual=await element.innerText();
    for(const label of labels)assert(actual.includes(label),`Expected “${label}” in “${actual}”.`);
  };
  const answers=async request=>(await workspace(alice)).discussions.filter(r=>r.action==='respond'&&r.target.entryId===request.id);
  const respond=async request=>{
    const route=new URLSearchParams({comparison:thread.id,view:'inquiry',entry:request.id,layout:'outline'});
    await page.goto(env.APP_ORIGIN+'/#'+route);
    await page.locator('#outline-comparison').waitFor();
    await button('Respond').tap();
    await includes(pop.locator('.interaction-context'),claimTitle,bob.name,alice.name,request.body);
    await pop.locator('input[value="answer"]').check();
    await noOverflow();
  };
  await respond(requests[0]);
  await includes(pop.locator('.interaction-addressed'),duplicate);
  await button('Use an existing node').tap();
  const search=pop.locator('#interaction-node-search'),mine=pop.locator('#interaction-mine');
  const results=pop.locator('.interaction-node-results button[data-node-id]');
  const ids=()=>results.evaluateAll(rows=>rows.map(row=>row.dataset.nodeId).sort());
  await results.first().waitFor();
  const firstPage=await results.count();
  assert(firstPage<=20,'The picker initially renders a bounded number of results.');
  await button('Show more nodes').tap();
  assert((await results.count())>firstPage);
  await mine.uncheck();await search.fill(duplicate);
  assert.deepEqual(await ids(),[west.id,east.id,other.id].sort(),'A private node must not appear, even for the owner.');
  await mine.check();assert.deepEqual(await ids(),[west.id,east.id].sort());
  await includes(pop.locator('.interaction-node-results'),'West station','East station');
  await search.fill('east station crossing');
  assert.deepEqual(await ids(),[east.id]);
  await pop.locator('.interaction-node-results [data-node-id="'+east.id+'"]').tap();
  const preview=pop.locator('.interaction-reference-preview');
  await includes(preview,duplicate,'East station',before.name,bob.name,'Status Quo');
  await noOverflow();
  assert.equal(await pop.locator('#interaction-comment').inputValue(),'');
  await send();await saved();
  const [existing]=await answers(requests[0]);
  assert.equal(existing.body,'');assert.equal(existing.interaction.recipientId,alice.id);
  assert.deepEqual(existing.interaction.reference.target,{type:'node',mapId:before.id,nodeId:east.id});
  assert.deepEqual(writes,[['discussion']]);assert.deepEqual(await sharedMap(),before);

  await page.setViewportSize({width:390,height:844});
  await respond(requests[1]);
  await button('Create a node in my map').tap();
  const map=pop.locator('#interaction-new-map'),frame=pop.locator('#interaction-new-frame');
  assert.deepEqual(await map.locator('option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean)),[before.id]);
  assert.equal(await map.inputValue(),before.id);
  await frame.selectOption('action');
  await includes(pop.locator('.interaction-audience'),'Transformative Action');
  await frame.selectOption('status');
  const title='Buses wait through two green lights',comment='I see this every morning at East station.';
  const newTitle=pop.locator('#interaction-new-title');
  await newTitle.fill(title);await pop.locator('#interaction-comment').fill(comment);
  const audience=await pop.locator('.interaction-audience').innerText();
  assert.match(audience,/comparison/i);assert.match(audience,/shared/i);
  await includes(pop.locator('.interaction-audience'),alice.name,before.name,'Status Quo');
  await noOverflow();assert.equal(writes.length,1);
  loseAcknowledgement=true;await send();
  await pop.getByRole('alert').filter({hasText:'acknowledgement was lost'}).waitFor();
  assert.equal(await newTitle.inputValue(),title);
  assert.deepEqual(writes[1],['discussion','idea','map']);
  await newTitle.fill('Further edits after the lost reply');await send();
  await pop.getByRole('alert').filter({hasText:'further changes'}).waitFor();
  assert.equal(await newTitle.inputValue(),'Further edits after the lost reply');
  await newTitle.fill(title);await send();await saved();
  assert.equal(writes.length,2,'Retry acknowledges the same message, idea and node.');
  const replies=await answers(requests[1]),sent=await sharedMap();
  assert.equal(replies.length,1);assert.equal(replies[0].body,comment);
  const added=sent.nodes.filter(n=>n.title===title);
  assert.equal(added.length,1);assert.equal(added[0].parent,'status');
  assert.equal(sent.nodes.length,before.nodes.length+1);
  assert.deepEqual(replies[0].interaction.reference.target,{type:'node',mapId:sent.id,nodeId:added[0].id});
  assert.deepEqual(sent.relations,before.relations,'A citation does not create a reason link.');
  assert((await sharedMap(reader)).nodes.some(n=>n.id===added[0].id));
  assert.equal((await workspace(reader)).discussions.length,0,'The shared map audience cannot see the two-person conversation.');
  await includes(preview,title);
  await includes(pop.locator('.interaction-context'),claimTitle,requests[1].body);
  await page.waitForFunction(()=>{
    const box=document.querySelector('.discussion-popover .interaction-context')?.getBoundingClientRect();
    return box&&box.top>=0&&box.bottom<=innerHeight;
  });

  await button('Review adding this reason').tap();
  const mode=pop.locator('#application-mode'),review=pop.locator('#application-preview');
  assert.equal(await mode.inputValue(),'existing');
  assert.equal(await pop.locator('#application-existing').inputValue(),added[0].id);
  await includes(review,claimTitle,title);
  await mode.selectOption('copy');
  assert(await pop.locator('#application-title').isVisible());
  assert.match(await review.innerText(),/copy/i);
  await mode.selectOption('existing');
  assert.equal(await pop.locator('#application-existing').inputValue(),added[0].id);
  await includes(review,claimTitle,title);
  await noOverflow();assert.equal(writes.length,2);
  loseAcknowledgement=true;
  await button('Apply to my map').tap();
  await pop.getByRole('alert').filter({hasText:'acknowledgement was lost'}).waitFor();
  await mode.selectOption('copy');
  const editedTitle=pop.locator('#application-title');
  await editedTitle.fill('A further edit to the reason');
  await button('Apply to my map').tap();
  await pop.getByRole('alert').filter({hasText:'already applied'}).waitFor();
  assert.equal(await editedTitle.inputValue(),'A further edit to the reason');
  await editedTitle.fill(title);await mode.selectOption('existing');
  await button('Apply to my map').tap();await pop.getByText('Applied to your map',{exact:true}).waitFor();
  assert.equal(writes.length,3,'Only the original link should have been written.');
  const applied=await sharedMap();
  assert.equal(applied.nodes.length,sent.nodes.length,'The review reused the cited node.');
  assert.deepEqual(applied.relations.map(e=>[e.from,e.to,e.type]),[[added[0].id,claim.id,'reason']]);

  // A message from a comparison with a private map reaches the other participant
  // only after the owner shares that map. The compose form must explain this.
  const privateMap=(await workspace()).maps.find(m=>m.name==='Private plans');
  const {comparisonThread:privateThread}=await startAccountComparison(store,bob.id,{aMapId:privateMap.id,bMapId:originMap.id});
  await page.goto(env.APP_ORIGIN+'/?private#'+new URLSearchParams({comparison:privateThread.id,view:'inquiry',layout:'outline'}));
  await page.locator('#outline-comparison .outline-node-card[data-node-id="'+other.id+'"]').getByRole('button',{name:/^Actions for /}).tap();
  await button('Request reason').tap();
  const warning=await pop.locator('.interaction-audience').innerText();
  assert.match(warning,/Alice/);assert.match(warning,/private/i);assert.match(warning,/later|if you share/i);
  await pop.locator('#interaction-comment').fill('What contributes to the delays?');
  await button('Send request').tap();await saved();
  const privateMessages=async actor=>(await workspace(actor)).discussions.filter(r=>r.comparisonId===privateThread.id);
  assert.equal((await privateMessages(bob)).length,1);assert.equal((await privateMessages(alice)).length,0);
  await edit(store,bob,ws=>{ws.maps.find(m=>m.id===privateMap.id).visibility='shared';});
  assert.equal((await privateMessages(alice)).length,1);assert.equal((await privateMessages(reader)).length,0);

  // The incoming question can lose access independently of the draft. A
  // refreshed form must clear the quote and its citation, keeping Bob's text.
  const setReaderVisibility=visibility=>edit(store,reader,ws=>{ws.maps.find(m=>m.ownerId===reader.id).visibility=visibility;});
  let incoming;
  await edit(store,alice,ws=>{
    const reference={type:'node',mapId:ws.maps.find(m=>m.ownerId===reader.id).id,nodeId:log.id};
    incoming=makeDiscussion(ws,{comparisonId:thread.id,kind:'interaction',action:'request_explanation',target,
      body:'Does this schedule apply on weekends?',interaction:{mode:'inquiry',options:[],reference}},alice.id);
    ws.discussions.push(incoming);
  });
  await respond(incoming);await includes(pop.locator('.interaction-addressed'),incoming.body,log.title);
  const unsent='I will check the weekend service.',beforeSend=writes.length;
  await pop.locator('#interaction-comment').fill(unsent);
  await setReaderVisibility('private');
  await send();await pop.getByRole('alert').waitFor();
  assert(!(await workspace()).discussions.some(r=>r.id===incoming.id));
  const remaining=await pop.innerText();
  assert(!remaining.includes(incoming.body)&&!remaining.includes(log.title),'A revoked question and its citation must disappear together.');
  assert.equal(await pop.locator('#interaction-comment').inputValue(),unsent);
  assert.equal(writes.length,beforeSend);
  page.once('dialog',dialog=>dialog.accept());await button('Close').tap();
  await setReaderVisibility('shared');
  await page.goto('about:blank');

  // Review must also forget revoked wording in prefilled fields while
  // preserving the participant's own unsaved edits for copying.
  await respond(requests[1]);await button('Use an existing node').tap();
  await search.fill(log.title);await results.tap();await send();await saved();
  await button('Review adding this reason').tap();
  assert.equal(await pop.locator('#application-title').inputValue(),log.title);
  const explanation='My own note about the weekend service.',beforeApply=writes.length;
  await pop.locator('#application-summary').fill(explanation);
  await setReaderVisibility('private');await button('Apply to my map').tap();
  await pop.getByRole('alert').waitFor();
  assert(!(await pop.innerText()).includes(log.title));assert.equal(await pop.locator('#application-title').count(),0);
  assert.equal(await pop.locator('#application-summary:visible').inputValue(),explanation);
  assert.equal(await button('Apply to my map').count(),0);
  assert.equal(writes.length,beforeApply);assert.deepEqual(await sharedMap(),applied);
  page.once('dialog',dialog=>dialog.accept());await button('Close').tap();
  await setReaderVisibility('shared');
  await page.goto('about:blank');

  // A third person's map can become private mid-draft. Even after removing that
  // citation, a concurrent edit of the original claim must block this send.
  await respond(requests[0]);
  const draft='This reply needs the original claim and a visible source.';
  await pop.locator('#interaction-comment').fill(draft);
  await button('Use an existing node').tap();
  await mine.uncheck();await search.fill(log.title);await results.tap();
  const writeCount=writes.length;
  await setReaderVisibility('private');
  await send();await pop.getByRole('alert').filter({hasText:/referenc|no longer available/i}).waitFor();
  assert.match(await preview.innerText(),/unavailable|no longer available/i);
  assert(!(await pop.innerText()).includes(log.title),'A revoked reference must leave no visible wording.');
  assert.equal(await pop.locator('#interaction-comment').inputValue(),draft);
  await button('Remove reference').tap();
  await edit(store,bob,ws=>{
    const map=ws.maps.find(m=>m.id===before.id);
    map.nodes.find(n=>n.id===claim.id).title='Give all buses priority at crossings';
    synchronizeIdeas(ws,map);
  });
  await send();await pop.getByRole('alert').filter({hasText:/claim changed/i}).waitFor();
  assert.equal(await pop.locator('#interaction-comment').inputValue(),draft);
  assert.equal(writes.length,writeCount);assert.equal((await answers(requests[0])).length,1);
  assert.deepEqual(errors,[]);
  console.log('Inquiry checks passed for question context, reference search and privacy, node-only answers, shared audiences, save retries, reason reuse and stale drafts.');
}finally{await browser.close();}
