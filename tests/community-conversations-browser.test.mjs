import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,owner,guest,third,store,auth}=await membershipFixture();
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const assets=await clientAssets(),errors=[],requests=[];
const subject='Our library closes before people finish work';
const existing='There is no free meeting room nearby';
const privateQuestion='Which days does this happen?';
const question='Why would later hours help?';
const existingReply='The library is our only free option.';
const addedTitle='Keep the library open on Thursdays';
const newReply='Thursday evenings work well for my family.';

// The owner, Alice, is deliberately outside the conversation between Bob and
// Taylor. Everyone joins through the Worker. No invitations leave the fixture.
async function membership(person,command='',params={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+(command?'/'+command:''),{
    method:command?'POST':'GET',headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':'community-membership-v1'},
    body:command?JSON.stringify({actorId:person.id,...params}):undefined
  }),env,{auth:auth(person),store});
  assert.equal(response.status,200,command);
  return response.json();
}
async function group(name){
  const {communityId}=await membership(owner,'create',{name,purpose:'Explore our neighborhood.',requestId:crypto.randomUUID()});
  const {membershipId,permissionRevision}=(await membership(owner)).communities.find(c=>c.id===communityId);
  for(const person of [guest,third]){
    const {code}=await membership(owner,'invite',{communityId,membershipId,permissionRevision,email:person.email});
    const {invitationId}=await membership(person,'preview',{code});
    await membership(person,'join',{code,invitationId});
  }
  return {id:communityId,name,base:'/api/communities/'+communityId};
}
async function signedIn(person,space,width=1366,height=900,hash='library=maps'){
  const page=await browser.newPage({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const file=assets[url.pathname];
      return file?route.fulfill({body:file.body,contentType:file.type}):route.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
      env,{auth:auth(person),store});
    const body=await response.text();
    if(!response.ok)errors.push([url.pathname,response.status,JSON.parse(body).error]);
    requests.push({page,method:req.method(),path:url.pathname,body});
    await route.fulfill({status:response.status,contentType:'application/json',body});
  });
  await page.goto(env.APP_ORIGIN+'/#space='+space.id+'&'+hash);
  await ready(page,space);
  return page;
}
async function ready(page,space){
  await page.locator('#workspace-space:visible').waitFor();
  assert.equal(await page.locator('#workspace-space').inputValue(),space.id);
  assert.equal(params(page).get('space'),space.id);
  const read=requests.findLast(r=>r.page===page&&r.path===space.base+'/workspace'&&r.method==='GET');
  assert(read,'Expected a scoped workspace for '+space.name);
  return JSON.parse(read.body).workspace;
}
async function reload(page,space){
  await page.reload();
  return ready(page,space);
}
const params=page=>new URLSearchParams(new URL(page.url()).hash.slice(1));
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const use=el=>el.page().viewportSize().width<600?el.tap():el.press('Enter');
const panel=page=>page.locator('.discussion-popover');
const activity=page=>page.locator('#activity-dialog');
const mapCard=(page,id)=>page.locator('#library-results .library-card[data-map="'+id+'"]');
const comparison=(page,id)=>page.locator('#library-results .library-card[data-comparison="'+id+'"]');
const byBody=(ws,text)=>ws.discussions.find(r=>r.body===text);
async function screen(page,name,action){
  if(action)await action.evaluate(el=>el.scrollIntoView({block:'end'}));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
    [...document.querySelectorAll('dialog[open],.discussion-popover:not([hidden])')].every(el=>el.scrollWidth<=el.clientWidth+1)),
    name+' should fit without horizontal scrolling');
  const dir=process.env.HARMONIOUS_CONVERSATION_SCREENSHOTS;
  if(!dir)return;
  await page.evaluate(()=>document.fonts.ready);
  if(page.viewportSize().width<600)await page.waitForTimeout(300);
  assert(!(await page.locator('body').innerText()).includes('@'));
  await page.screenshot({path:dir+'/'+name+'.png'});
}
async function create(page,space,title,...nodes){
  await use(button(page,'Create map'));
  await page.locator('#community-map-name').fill(title);
  await use(page.locator('#community-map-save'));
  await page.locator('#editor-main').waitFor();
  if(page.viewportSize().width>=600)await use(page.locator('#presentation-outline'));
  for(const idea of nodes){
    await use(page.locator('#outline-map [data-outline-node="status"] [data-outline-action="add"]').first());
    await page.locator('#child-title').fill(idea);
    const save=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===space.base+'/workspace');
    await use(page.locator('#child-submit'));
    assert((await save).ok());
    await use(page.locator('.node-face-done'));
    await page.locator('#storage-status').filter({hasText:'All changes saved'}).waitFor();
  }
  const id=await page.locator('#map-select').inputValue();
  const map=(await reload(page,space)).maps.find(m=>m.id===id);
  assert.equal(map.visibility,'private');
  for(const idea of nodes)assert(map.nodes.some(n=>n.title===idea));
  return map;
}
async function myMaps(page){
  if(!await page.locator('#library-workspace').isVisible())await use(page.locator('#discover-mode'));
  await use(button(page,'My maps'));
}
async function share(page,space,map,earlier=false){
  await myMaps(page);
  await use(button(mapCard(page,map.id),'Share…'));
  const review=page.locator('#community-share-dialog');
  const text=await review.innerText();
  assert(text.includes(space.name));
  if(earlier){
    assert.match(text,/earlier messages/i);
    await screen(page,'share');
  }
  await use(page.locator('#community-share-confirm'));
  await button(mapCard(page,map.id),'Make private').waitFor();
}
async function inbox(page,unread){
  await use(page.locator('#activity-open'));
  await page.locator('#activity-dialog[open][aria-busy="false"]').waitFor();
  assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),String(unread));
  const groups=activity(page).locator('.activity-group');
  if(await groups.count()===1&&!await groups.evaluate(el=>el.open))await use(groups.locator('summary'));
  return activity(page);
}
async function emptyInbox(page){
  const dialog=await inbox(page,0);
  assert.equal(await dialog.locator('.activity-item').count(),0);
  await use(button(dialog,'Close'));
}
async function openItem(page,item){
  await use(button(activity(page).locator('.activity-item').filter({hasText:item.body}),'Open activity'));
  await activity(page).waitFor({state:'hidden'});
  await panel(page).getByText(item.body,{exact:true}).first().waitFor();
  assert.equal(params(page).get('entry'),item.id);
  assert.equal(params(page).get('comparison'),item.comparisonId);
  assert.equal(params(page).get('view'),'inquiry');
}
async function answer(page){
  const pop=panel(page);
  await use(button(pop,'Respond'));
  assert((await pop.locator('.interaction-context').innerText()).includes(question));
  await pop.locator('input[value="answer"]').check();
}
async function follow(page,space,entry,node){
  const pop=panel(page);
  await use(button(pop,'Show referenced node'));
  const back=button(page,'Back to conversation');
  await back.waitFor();
  assert.equal(params(page).get('space'),space.id);
  assert.equal(params(page).get('node'),node.id);
  assert(!params(page).has('comparison')&&!params(page).has('entry'));
  await reload(page,space);
  await use(back);
  await pop.getByText(entry.body,{exact:true}).first().waitFor();
  assert.equal(params(page).get('entry'),entry.id);
  assert.equal(params(page).get('comparison'),entry.comparisonId);
}

async function comparisonLink(page,space,thread,view,entry){
  const route=new URLSearchParams({space:space.id,layout:'outline',comparison:thread,view});
  if(entry)route.set('entry',entry);
  await page.goto(env.APP_ORIGIN+'/#'+route);
}
const nodeAction=(page,node)=>use(page.locator('#outline-comparison [data-node-id="'+node.id+'"]').getByRole('button',{name:/^Actions for /}));
const select=(page,label)=>use(button(panel(page),label).first());

async function privateCounterpart(page,space,thread,map){
  await comparisonLink(page,space,thread,'compare');
  await nodeAction(page,map.nodes.find(n=>n.parent==='status'));
  await select(page,'Request counterpart');
  const prompt='Which gathering places would you add?';
  await panel(page).locator('#discussion-body').fill(prompt);
  await select(page,'Save for myself');
  await button(panel(page),'Edit').waitFor();
  const request=byBody(await reload(page,space),prompt);
  assert.equal(request.kind,'counterpart');
  await select(page,'Close');
  return request;
}

async function dialogue(bob,taylor,space,thread,claim,counterpart){
  const desktop=panel(bob),phone=panel(taylor);
  await comparisonLink(taylor,space,thread,'compare',counterpart.id);
  await select(taylor,'Create counterpart in my map');
  await phone.locator('#counterpart-title').fill('Shared reading rooms');
  assert((await phone.locator('#counterpart-audience').innerText()).includes(space.name));
  await select(taylor,'Create and link counterpart');
  await phone.getByText('Comparable nodes linked. Agreement has not been judged.').first().waitFor();
  assert((await reload(taylor,space)).discussions.some(r=>r.kind==='correspondence'&&r.comparisonId===thread));

  const challenge='Does this apply to every branch?';
  await comparisonLink(bob,space,thread,'argument');
  await nodeAction(bob,claim);
  await select(bob,'Dispute reasoning');
  await desktop.locator('.interaction-options input[type=checkbox]').first().check();
  await desktop.locator('#interaction-comment').fill(challenge);
  await select(bob,'Send dispute');
  await button(desktop,'Edit').first().waitFor();
  const dispute=byBody(await reload(bob,space),challenge);
  assert.equal(dispute.target.nodeId,claim.id);

  const response='The downtown branch has extended hours.';
  await comparisonLink(taylor,space,thread,'argument',dispute.id);
  await select(taylor,'Respond');
  await phone.locator('.interaction-options input[value=partly_accept]').first().check();
  await phone.locator('#interaction-comment').fill(response);
  await select(taylor,'Send response');
  await button(phone,'Edit').first().waitFor();
  const reply=byBody(await reload(taylor,space),response);
  assert.equal(reply.target.entryId,dispute.id);

  const explanation='We disagree about which locations count as branches.';
  await comparisonLink(bob,space,thread,'argument',reply.id);
  await select(bob,'Propose standstill');
  await desktop.locator('#standstill-explanation').fill(explanation);
  await select(bob,'Propose standstill');
  await desktop.locator('.standstill-status').waitFor();
  const proposal=byBody(await reload(bob,space),explanation);
  assert.equal(proposal.standstill.disputeId,dispute.id);
  await comparisonLink(taylor,space,thread,'argument',proposal.id);
  await select(taylor,'Confirm standstill');
  await select(taylor,'Confirm standstill');
  await phone.locator('.standstill-status').filter({hasText:'Standstill confirmed'}).waitFor();
  await screen(taylor,'standstill-phone');
}

try{
  const oak=await group('Oak Street'),river=await group('River Club');
  const taylor=await signedIn(third,oak,390,844);
  const theirMap=await create(taylor,oak,'A place to meet',subject,existing);
  const claim=theirMap.nodes.find(n=>n.title===subject);
  const cited=theirMap.nodes.find(n=>n.title===existing);
  await share(taylor,oak,theirMap);
  const bob=await signedIn(guest,oak,1366,1200);
  const myMap=await create(bob,oak,'Open spaces','Neighbors need room to meet');
  await myMaps(bob);
  await use(button(bob,'Explore maps'));
  await use(button(mapCard(bob,theirMap.id),'Compare with my map'));
  await bob.locator('#compare-map-a').selectOption(myMap.id);
  assert.match(await bob.locator('#comparison-map-help').innerText(),/Only you/i);
  await use(bob.locator('#start-comparison'));
  await bob.waitForURL(/[#&]comparison=/);
  const thread=params(bob).get('comparison');
  assert.equal(params(bob).get('space'),oak.id);
  await use(bob.locator('#presentation-canvas'));
  const branch=bob.locator('#compare-canvas [data-map-id="'+theirMap.id+'"][data-node-id="status"] .toggle');
  if(await branch.getAttribute('aria-expanded')==='false')await use(branch);
  await use(bob.locator('#compare-canvas [data-node-id="'+claim.id+'"] .node-main'));
  const desktop=panel(bob),phone=panel(taylor);
  await use(button(desktop,'Ask a question'));
  await use(button(desktop,'Request explanation'));
  const privacy=await desktop.locator('.interaction-audience').innerText();
  assert.match(privacy,/Only you can read/);
  assert.match(privacy,/Taylor.*earlier messages/);
  await desktop.locator('#interaction-comment').fill(privateQuestion);
  await screen(bob,'private',button(desktop,'Save for myself'));
  await use(button(desktop,'Save for myself'));
  await button(desktop,'Edit').waitFor();
  assert(byBody(await reload(bob,oak),privateQuestion));
  await use(button(desktop,'Close'));
  const counterpart=await privateCounterpart(bob,oak,thread,myMap);
  const before=await reload(taylor,oak);
  assert(!byBody(before,counterpart.body));
  assert(!JSON.stringify(before).includes(privateQuestion));
  assert.equal(before.comparisonThreads.length,0);
  await emptyInbox(taylor);

  // The separate share is explicit. Taylor can now see the earlier question,
  // but a private save never creates an alert, even retroactively.
  await share(bob,oak,myMap,true);
  const visible=await reload(taylor,oak);
  assert(byBody(visible,privateQuestion));
  await emptyInbox(taylor);
  await use(bob.locator('#comparison-mode'));
  await use(button(comparison(bob,thread),'Open comparison'));
  await use(bob.locator('#presentation-outline'));
  await use(bob.locator('#reasoning-compare-mode'));
  await nodeAction(bob,claim);
  await use(button(desktop,'Ask a question'));
  await use(button(desktop,'Request reason'));
  assert.match(await desktop.locator('.interaction-audience').innerText(),/Only you and Taylor/);
  await desktop.locator('#interaction-comment').fill(question);
  await screen(bob,'question',button(desktop,'Send request'));
  await use(button(desktop,'Send request'));
  await button(desktop,'Edit').waitFor();

  // Both questions refer to the same node. Activity must open the shared
  // one and each response must keep the exact addressed message.
  const shared=await reload(taylor,oak);
  const request=byBody(shared,question);
  assert.equal(request.comparisonId,thread);
  assert.deepEqual(request.target,{type:'node',mapId:theirMap.id,nodeId:claim.id});
  const alerts=await inbox(taylor,1);
  assert.equal(await alerts.locator('.activity-item').count(),1);
  await screen(taylor,'activity-phone');
  await openItem(taylor,request);
  assert.equal(params(taylor).get('layout'),'outline');
  assert.match(await phone.locator('.interaction-context').innerText(),/Status Quo/);
  assert.match(await phone.locator('.interaction-audience').innerText(),/Only you and Bob/);
  const questionLink=taylor.url();
  await screen(taylor,'inquiry-phone');
  await answer(taylor);
  await use(button(phone,'Use an existing node'));
  await use(phone.locator('.interaction-node-results [data-node-id="'+cited.id+'"]'));
  await phone.locator('#interaction-comment').fill(existingReply);
  await screen(taylor,'existing-phone',button(phone,'Send response'));
  await use(button(phone,'Send response'));
  await button(phone,'Edit').first().waitFor();
  const first=await reload(bob,oak);
  const reply=byBody(first,existingReply);
  assert.equal(reply.target.entryId,request.id);
  assert.deepEqual(reply.interaction.reference.target,{type:'node',mapId:theirMap.id,nodeId:cited.id});
  assert.deepEqual(first.maps.find(m=>m.id===theirMap.id).nodes,theirMap.nodes);
  await inbox(bob,1);
  await openItem(bob,reply);
  await follow(bob,oak,reply,cited);
  await inbox(bob,0);
  await use(button(activity(bob),'Mute this comparison'));
  await button(activity(bob),'Unmute this comparison').waitFor();
  await use(button(activity(bob),'Close'));

  // A second response adds a shared node, without sharing the message.
  await taylor.goto(questionLink);
  await answer(taylor);
  await use(button(phone,'Create a node in my map'));
  await phone.locator('#interaction-new-frame').selectOption('action');
  const who=await phone.locator('.interaction-audience').innerText();
  for(const value of ['Bob','Oak Street','Transformative Action'])assert(who.includes(value),who);
  assert(!who.includes('beta'));
  await phone.locator('#interaction-new-title').fill(addedTitle);
  await phone.locator('#interaction-comment').fill(newReply);
  await screen(taylor,'audience-phone',button(phone,'Send response and add shared node'));
  await use(button(phone,'Send response and add shared node'));
  await button(phone,'Edit').first().waitFor();
  const latest=await reload(taylor,oak);
  const second=byBody(latest,newReply);
  assert.equal(second.target.entryId,request.id);
  const added=latest.maps.find(m=>m.id===theirMap.id).nodes.find(n=>n.title===addedTitle);
  assert.equal(added.parent,'action');
  assert.deepEqual(second.interaction.reference.target,{type:'node',mapId:theirMap.id,nodeId:added.id});
  const updates=await inbox(bob,0);
  assert.match(await updates.locator('.activity-item').filter({hasText:newReply}).innerText(),/Muted when received/);
  await openItem(bob,second);
  const link=bob.url();
  await reload(bob,oak);
  await desktop.getByText(newReply,{exact:true}).first().waitFor();
  assert.equal(params(bob).get('entry'),second.id);
  await screen(bob,'response');
  await follow(bob,oak,second,added);

  await use(button(desktop,'Close'));
  await use(bob.locator('#comparison-mode'));
  await use(button(comparison(bob,thread),'Conversations'));
  const overview=desktop.locator('.conversation-overview');
  await overview.getByRole('searchbox',{name:'Search conversations'}).fill('Thursday evenings');
  await overview.locator('button[data-entry="'+second.id+'"]').waitFor();
  assert.equal(await overview.locator('button[data-entry="'+reply.id+'"]').count(),0);
  await screen(bob,'search');
  assert(!bob.url().includes('Thursday'));
  await use(overview.locator('button[data-entry="'+second.id+'"]'));
  await desktop.getByText(newReply,{exact:true}).first().waitFor();

  await dialogue(bob,taylor,oak,thread,claim,counterpart);

  // Neither the community owner nor the same participant in another space
  // receives the exchange, a count, or a private excerpt via a guessed URL.
  const route=new URLSearchParams(new URL(link).hash.slice(1));
  route.delete('space');
  const alice=await signedIn(owner,oak,320,720,route.toString());
  const elsewhere=await signedIn(guest,river,1366,900,route.toString());
  for(const [page,space] of [[alice,oak],[elsewhere,river]]){
    const ws=await ready(page,space);
    assert.equal(ws.comparisonThreads.length,0);
    assert.equal(ws.discussions.length,0);
    assert.equal(ws.maps.some(m=>m.nodes.some(n=>n.title===addedTitle)),page===alice);
    await emptyInbox(page);
    for(const value of [privateQuestion,question,existingReply,newReply,thread,request.id,second.id]){
      assert(!requests.some(r=>r.page===page&&r.body.includes(value)));
      assert(!(await page.locator('body').innerText()).includes(value));
    }
  }
  await myMaps(alice);
  await use(button(alice,'Explore maps'));
  await use(button(mapCard(alice,theirMap.id),'View map'));
  const sharedNode=alice.getByText(addedTitle,{exact:true}).first();
  await sharedNode.waitFor();
  await sharedNode.evaluate(el=>el.scrollIntoView({block:'center'}));
  await screen(alice,'owner-phone');

  // A second tab is composing a question when the network fails. Losing
  // the source later must leave only the writer's own unsent text.
  const draft=await signedIn(guest,oak,1366,900,'layout=outline&comparison='+thread+'&view=compare');
  await nodeAction(draft,cited);
  await select(draft,'Ask a question');
  await select(draft,'Request explanation');
  const words='Could you explain what free means here?';
  await panel(draft).locator('#interaction-comment').fill(words);
  await select(draft,'Use an existing node');
  await draft.locator('.interaction-node-results [data-node-id="'+claim.id+'"]').first().click();
  let interrupted=false;
  await draft.route('**/api/communities/**/workspace**',route=>{
    if(interrupted||route.request().method()!=='PUT')return route.fallback();
    interrupted=true;
    return route.abort();
  });
  await select(draft,'Send request');
  await panel(draft).locator('[role=alert]').waitFor();
  assert(interrupted);
  assert.equal(await panel(draft).locator('#interaction-comment').inputValue(),words);

  // Bob still has alerts on screen when Taylor withdraws the map.
  // Check a refresh of that inbox as well as reopening the saved link.
  const stale=await inbox(bob,0);
  assert((await stale.locator('.activity-item').count())>=2);
  await select(taylor,'Close');
  await myMaps(taylor);
  const source=mapCard(taylor,theirMap.id);
  await use(button(source,'Make private'));
  await button(source,'Share…').waitFor();
  await draft.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const recovery=draft.locator('#unsent-conversation');
  await recovery.waitFor();
  assert.equal(await recovery.locator('textarea').inputValue(),words);
  const remaining=await draft.locator('body').innerText();
  for(const hidden of [subject,existing,question,newReply])assert(!remaining.includes(hidden));
  await use(button(recovery,'Discard text'));
  await recovery.waitFor({state:'detached'});
  assert(!JSON.stringify(await reload(draft,oak)).includes(words));
  await draft.close();
  await use(button(stale,'Refresh'));
  await stale.locator('.activity-item').first().waitFor({state:'detached'});
  assert(!(await stale.innerText()).includes(newReply));
  await use(button(stale,'Close'));
  await bob.goto(link);
  const after=await reload(bob,oak);
  for(const text of [subject,addedTitle,question,existingReply,newReply]){
    assert(!JSON.stringify(after).includes(text));
    assert(!(await bob.locator('body').innerText()).includes(text));
  }
  await emptyInbox(bob);
  assert(!requests.some(r=>/^\/api\/(workspace|comparisons|activity)/.test(r.path)));
  assert.deepEqual(errors,[]);
  console.log('Community conversations passed for private saves, named sharing, two reply paths, Activity, scoped links, search, counterparts, standstills, owner privacy and withdrawal.');
}catch(error){
  console.error('Community conversation errors',errors);
  throw error;
}finally{
  await browser.close();
  await db.close();
}
