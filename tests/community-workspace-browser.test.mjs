import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {edit,addNode} from './accounts.test.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,store,owner,guest,outsider,auth}=await membershipFixture();
const assets=await clientAssets(),errors=[],calls=[];
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const beta={id:'',name:'Harmonious beta',idea:'Personal notes for the week'};
const title='My worldview';

// Seed through the ordinary membership API, with no hosted data or mail.
async function membership(person,command,params={}){
  const request=new Request(env.APP_ORIGIN+'/api/communities'+(command?'/'+command:''),{
    method:command?'POST':'GET',headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':'community-membership-v1'},
    body:command?JSON.stringify({actorId:person.id,...params}):undefined
  });
  const response=await handleAccountAPI(request,env,{store,auth:auth(person)});
  assert.equal(response.status,200,command);
  return response.json();
}
async function group(name,purpose,idea){
  const {communityId}=await membership(owner,'create',{name,purpose,requestId:crypto.randomUUID()});
  const current=async person=>(await membership(person)).communities.find(c=>c.id===communityId);
  const {membershipId,permissionRevision}=await current(owner);
  const scope={communityId,membershipId,permissionRevision};
  const {id:invitationId,code}=await membership(owner,'invite',{...scope,email:guest.email});
  await membership(guest,'preview',{code});
  await membership(guest,'join',{code,invitationId});
  const member=await current(guest);
  const target={...scope,targetId:member.membershipId,targetRevision:member.permissionRevision};
  return {id:communityId,name,idea,remove:()=>membership(owner,'remove',target),
    promote:()=>membership(owner,'role',{...target,role:'facilitator'})};
}

// The browser supplies every workspace request. Replace only network
// transport and the identity provider, keeping Worker and database checks.
async function signedIn(person,width=1366,height=900,hash='library=maps',context=null){
  context??=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  const page=await context.newPage();
  await page.setViewportSize({width,height});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{
      method:req.method(),headers:req.headers(),body:req.postDataBuffer()
    }),env,{store,auth:auth(person)});
    const body=await response.text();
    calls.push({page,method:req.method(),path:url.pathname,status:response.status,input:req.postData(),body});
    await route.fulfill({status:response.status,contentType:'application/json',body});
  });
  await page.goto(env.APP_ORIGIN+'/#'+hash);
  await page.locator('.account-menu > summary:visible, #workspace-unavailable:visible').first().waitFor();
  return page;
}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function activate(control){
  if(control.page().viewportSize().width<600)await control.tap();
  else await control.press('Enter');
}
const cards=page=>page.locator('#library-results .library-card[data-map]');
const menu=page=>page.locator('.account-menu > summary');
const space=page=>page.locator('#workspace-space');
async function fits(page){
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
    [...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().width<=innerWidth)),
    'Workspace controls should fit without horizontal scrolling');
}
async function screen(page,label){
  await fits(page);
  const dir=process.env.HARMONIOUS_WORKSPACE_SCREENSHOTS;
  if(!dir)return;
  await page.evaluate(()=>document.fonts.ready);
  // Allow Chromium's brief native tap highlight to fade in phone captures.
  if(page.viewportSize().width<600)await page.waitForTimeout(300);
  assert(await page.evaluate(()=>!/@/.test(document.body.innerText)),'Keep screenshots free of email addresses');
  await page.screenshot({path:dir+'/'+label+'.png',fullPage:true});
}
async function ready(page,group){
  await page.waitForFunction(id=>document.getElementById('workspace-space')?.value===id&&
    !document.body.classList.contains('account-locked')&&
    (document.getElementById('library-workspace')?.offsetWidth||document.getElementById('editor-main')?.offsetWidth),group.id);
  assert.equal(await space(page).locator('option:checked').innerText(),group.name);
  await fits(page);
}
async function switchTo(page,group){
  const loaded=page.waitForEvent('load');
  await space(page).selectOption(group.id);
  await loaded;
  await ready(page,group);
  assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('space')||'',group.id);
}
function snapshot(page,group){
  const path=group.id?'/api/communities/'+group.id+'/workspace':'/api/workspace';
  const last=calls.findLast(c=>c.page===page&&c.method==='GET'&&c.path===path);
  assert(last&&last.status===200,'Expected an authorized read from '+group.name);
  return JSON.parse(last.body).workspace;
}
async function library(page){
  if(!await page.locator('#library-workspace').isVisible())await activate(page.locator('#discover-mode'));
  await page.locator('#library-workspace').waitFor();
}
async function outline(page){
  await page.locator('#editor-main').waitFor();
  if(page.viewportSize().width>=600)await activate(page.locator('#presentation-outline'));
  await page.locator('#outline-map').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-presentation'),'outline');
}
const child=page=>page.locator('#outline-map [data-outline-node="status"] [data-outline-action="add"]').first();
async function draft(page,wording){
  await activate(child(page));
  await page.locator('#child-title').fill(wording);
}
const saved=page=>page.waitForFunction(()=>document.getElementById('storage-status')?.textContent==='All changes saved');
const saving=(page,group)=>page.waitForResponse(response=>response.request().method()==='PUT'&&
  new URL(response.url()).pathname==='/api/communities/'+group.id+'/workspace');
// The read before submit carries scope in its query. Fail just the write,
// then let every retry use the Worker and current database permissions.
async function busyMap(page,group){
  await page.route(env.APP_ORIGIN+'/api/communities/'+group.id+'/workspace',route=>{
    assert.equal(route.request().method(),'PUT');
    return route.fulfill({status:409,json:{code:'community_busy',error:'Community busy.'}});
  },{times:1});
  const submit=page.locator('#community-map-save');
  await activate(submit);
  await submit.filter({hasText:'Retry save'}).waitFor();
  await fits(page);
}
async function create(page,group,{copy=false,name=title}={}){
  if(copy)await activate(button(cards(page),'Copy map'));
  else await activate(button(page,'Create map'));
  const dialog=page.locator('#community-map-dialog');
  await dialog.waitFor();
  assert((await dialog.innerText()).includes(group.name));
  assert.match(await dialog.innerText(),/Only me|private/i);
  await page.locator('#community-map-name').fill(name);
  await activate(page.locator('#community-map-save'));
  await page.locator('#editor-main').waitFor();
  assert.equal(await page.locator('#map-heading').innerText(),name);
  assert((await page.locator('#workspace-label').innerText()).includes(group.name));
  if(!copy&&page.viewportSize().width>=600){
    await activate(page.locator('#presentation-canvas'));
    await page.locator('body[data-presentation="canvas"] #viewport').waitFor();
    await fits(page);
  }
  await outline(page);
  if(!copy){
    await draft(page,group.idea);
    const write=saving(page,group);
    await activate(page.locator('#child-submit'));
    assert((await write).ok());
    await activate(page.locator('.node-face-done'));
    await saved(page);
  }
  await fits(page);
  const id=await page.locator('#map-select').inputValue();
  assert(id);
  await page.reload();
  await ready(page,group);
  const map=snapshot(page,group).maps.find(m=>m.id===id);
  assert(map&&map.name===name&&map.visibility==='private');
  assert(map.nodes.some(n=>n.title===group.idea));
  return map;
}
async function cleanLibrary(page){
  await page.locator('#library-workspace').waitFor();
  assert.equal(await cards(page).count(),0);
  for(const id of ['comparison-mode','activity-open'])assert(await page.locator('#'+id).isVisible());
  for(const id of ['library-questionnaire','pods-mode'])
    assert(!await page.locator('#'+id).isVisible());
  await activate(menu(page));
  for(const id of ['download-workspace','open-workspace'])assert(!await page.locator('#'+id).isVisible());
  await page.keyboard.press('Escape');
  await fits(page);
}
async function download(page){
  const pending=page.waitForEvent('download');
  await activate(menu(page));
  await activate(page.locator('#download-workspace'));
  const file=await pending;
  const content=await readFile(await file.path(),'utf8');
  await file.delete();
  return content;
}
async function checkMatchingNames(twin){
  const oak=await group('Oak Street','Test distinct audiences.','A shared place to meet');
  const named=g=>({...g,name:g.name+' #'+g.id.slice(0,8).toUpperCase()});
  const a=await signedIn(owner,390,740);
  await switchTo(a,named(oak));
  const mine=await create(a,named(oak));
  const item=mine.nodes.find(n=>n.title===oak.idea);
  await outline(a);
  await activate(a.locator('#outline-map [data-outline-node="'+item.id+'"] [data-outline-action="edit"]'));
  const edited='A neighborhood meeting place';
  await a.locator('#title').fill(edited);
  await space(a).selectOption(twin.id);
  const dialog=a.locator('#workspace-switch-dialog');
  await dialog.waitFor();
  const message=await dialog.innerText();
  assert(message.includes(named(twin).name)&&message.includes(named(oak).name));
  const switched=a.waitForEvent('load');
  await activate(button(dialog,'Save and switch'));
  await switched;
  await ready(a,named(twin));
  assert(!JSON.stringify(snapshot(a,twin)).includes(edited));
  await switchTo(a,named(oak));
  assert(snapshot(a,oak).maps[0].nodes.some(n=>n.title===edited));
  assert.equal(await a.locator('#map-select').inputValue(),mine.id);
  await outline(a);
  // The native picker scrolls to the top. Measure and switch in one browser
  // task so a pending restore from the previous switch cannot alter the offset.
  const loading=a.waitForEvent('load');
  const offset=await space(a).evaluate((s,to)=>{
    scrollTo(0,360);
    const top=scrollY;
    s.value=to;s.dispatchEvent(new Event('change'));
    return top;
  },twin.id);
  assert(offset>0);
  await loading;
  await ready(a,named(twin));
  await switchTo(a,named(oak));
  await a.waitForFunction(savedTop=>Math.abs(window.scrollY-savedTop)<2,offset);
  await library(a);
  await activate(button(cards(a),'Share…'));
  assert((await a.locator('#community-share-dialog').innerText()).includes(named(oak).name));
  await a.keyboard.press('Escape');
  // A change of identity cannot expose prior affiliations.
  await a.route('**/api/communities',route=>route.fulfill({status:200,json:{actorId:guest.id,communities:[]}}),{times:1});
  await a.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await a.locator('#workspace-unavailable').waitFor();
  assert(!(await a.locator('body').innerText()).includes(oak.name));
  await a.close();
}
try{
  await edit(store,owner,ws=>addNode(ws,owner,beta.idea));
  const oak=await group('Oak Street','Share ideas for our neighborhood.','Streets should be safe to cross on foot');
  const river=await group('River Club','Look after our local waterways.','A healthy river needs connected habitats');
  const other=await signedIn(outsider,320,640);
  await cards(other).first().waitFor();
  assert.equal(await cards(other).count(),1);
  assert(!(await other.locator('body').innerText()).includes(oak.name));
  assert.equal(await space(other).locator('option:not([value=""])').count(),0);
  assert(!calls.some(c=>c.page===other&&c.path.startsWith('/api/communities/')));
  await other.close();

  const a=await signedIn(owner);
  await cards(a).first().waitFor();
  const mine=snapshot(a,beta).maps[0];
  assert.equal(mine.name,title);
  assert((await download(a)).includes(beta.idea));
  await switchTo(a,oak);
  await cleanLibrary(a);
  await screen(a,'empty-library');
  const oakMap=await create(a,oak);
  await outline(a);
  // A Philosophy attachment changes the audience-visible content even
  // when no words on the node itself have changed.
  const node=oakMap.nodes.find(n=>n.title===oak.idea);
  await activate(button(a.locator('#outline-map [data-outline-node="'+node.id+'"]'),'Open node'));
  await activate(button(a.locator('#outline-map-detail'),'Philosophy'));
  const philosophy=a.locator('.definitions-dialog'),attached='We have a duty to care for one another.';
  await philosophy.locator('#philosophy-new-title').fill('Care');
  await philosophy.locator('#philosophy-new-body').fill(attached);
  assert((await philosophy.innerText()).includes('Only me · '+oak.name));
  const attachment=saving(a,oak);
  await activate(button(philosophy,'Save philosophy'));
  const outcome=await attachment;
  assert(outcome.ok());
  const {changes}=outcome.request().postDataJSON();
  assert(changes.some(r=>r.kind==='map'&&r.id===oakMap.id&&r.expectedRevision>0));
  assert(changes.some(r=>r.kind==='discussion'&&r.value.target.mapId===oakMap.id));
  await saved(a);
  await a.reload();
  await ready(a,oak);
  await outline(a);
  const unfinished='A child draft belongs only to this map';
  await draft(a,unfinished);
  const prompt=a.locator('#workspace-switch-dialog');
  await space(a).selectOption(river.id);
  await activate(button(prompt,'Keep editing'));
  // The native close event removes the prompt asynchronously. Until then
  // the workspace picker ignores a second request to open it.
  await prompt.waitFor({state:'detached'});
  assert.equal(await a.locator('#child-title').inputValue(),unfinished);
  assert.equal(await space(a).inputValue(),oak.id);
  await space(a).selectOption(river.id);
  const discard=button(prompt,'Discard changes');
  await discard.waitFor();
  await Promise.all([a.waitForEvent('load'),activate(discard)]);
  await ready(a,river);
  await cleanLibrary(a);
  const riverMap=await create(a,river);
  assert.equal(new Set([mine.id,oakMap.id,riverMap.id]).size,3);
  assert(!JSON.stringify(snapshot(a,river)).includes(oak.idea));
  await library(a);
  await a.locator('#library-search').fill('River only');
  assert.equal(await cards(a).count(),0);
  await switchTo(a,oak);
  await library(a);
  const source=cards(a).filter({hasText:title});
  await source.waitFor();
  assert.equal(await a.locator('#library-search').inputValue(),'');
  assert.equal(await source.getAttribute('data-map'),oakMap.id);
  assert(!JSON.stringify(snapshot(a,oak)).includes(river.idea));
  await activate(button(a,'Philosophy'));
  await activate(button(a,'Create idea'));
  const principle='Walking distance';
  await a.locator('#definition-title').fill(principle);
  await a.locator('#definition-body').fill('A place we can comfortably reach on foot within fifteen minutes.');
  const writing=saving(a,oak);
  await activate(button(a,'Save library entry'));
  assert((await writing).ok());
  await saved(a);
  await a.keyboard.press('Escape');
  await activate(button(a,'My maps'));
  await source.waitFor();
  await screen(a,'my-maps');

  // Two members can use the same group. Sharing is a separate, named
  // decision. Merely opening a private map never puts it in a reader's list.
  const b=await signedIn(guest,390,844);
  await switchTo(b,oak);
  await cleanLibrary(b);
  assert.equal(snapshot(b,oak).maps.length,0);
  await activate(button(source,'Share…'));
  const consent=a.locator('#community-share-dialog');
  await consent.waitFor();
  const language=await consent.innerText();
  assert(language.includes(oak.name)&&language.includes(title));
  for(const rule of [/future|later/i,/cop/i,/admin|safety/i])assert.match(language,rule);
  assert(!calls.some(c=>c.path.endsWith('/sharing')));
  await screen(a,'share-confirmation');
  // A lost access check blocks publication even from an already open form.
  await a.route('**/api/communities',route=>route.fulfill({status:503,json:{error:'Offline for this check'}}),{times:1});
  await a.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const retry=button(a.locator('#workspace-spaces'),'Retry');
  await retry.waitFor();
  await activate(a.locator('#community-share-confirm'));
  await consent.locator('[role=status]').filter({hasText:/access/i}).waitFor();
  assert(!calls.some(c=>c.path.endsWith('/sharing')));
  await a.keyboard.press('Escape');
  await activate(retry);
  await retry.waitFor({state:'hidden'});
  await activate(button(source,'Share…'));
  await activate(a.locator('#community-share-confirm'));
  await button(source,'Make private').waitFor();
  assert.equal(await space(b).inputValue(),oak.id);
  await b.reload();
  await ready(b,oak);
  assert.deepEqual(snapshot(b,oak).maps.map(m=>m.id),[oakMap.id]);
  assert(snapshot(b,oak).discussions.some(d=>d.definitionRefs.some(ref=>ref.body===attached)));
  assert(!JSON.stringify(snapshot(b,oak)).includes(principle));
  await activate(button(b,'Explore maps'));
  await button(cards(b),'View map').waitFor();
  await screen(b,'explore-phone');

  // No copy should be made from a source that changed after the reader
  // opened the dialog, even when the source is still shared.
  await activate(button(cards(b),'Copy map'));
  const stale=b.locator('#community-map-dialog');
  await stale.waitFor();
  assert.equal(await b.locator('#community-map-name').inputValue(),title+' (copy)');
  await busyMap(b,oak);
  await activate(button(source,'Open map'));
  await activate(a.locator('#map-settings'));
  const updated='My worldview for Oak Street';
  await a.locator('#community-map-name').fill(updated);
  const renaming=saving(a,oak);
  await activate(a.locator('#community-map-save'));
  assert((await renaming).ok());
  await a.locator('#community-map-dialog').waitFor({state:'hidden'});
  await library(a);
  await cards(a).filter({hasText:updated}).waitFor();
  await activate(b.locator('#community-map-save'));
  await stale.locator('[role=status]').filter({hasText:/map changed or is no longer available/i}).waitFor();
  assert.equal(await b.locator('#community-map-save').innerText(),'Create copy');
  assert.equal(await b.locator('#community-map-name').inputValue(),title+' (copy)');
  assert(!calls.some(c=>c.page===b&&c.method==='PUT'));
  await activate(button(stale,'Close'));
  await cards(b).filter({hasText:updated}).waitFor();
  const copy=await create(b,oak,{copy:true,name:'My neighborhood plan'});
  assert.notEqual(copy.id,oakMap.id);
  assert.notEqual(copy.nodes.find(n=>n.title===oak.idea).id,oakMap.nodes.find(n=>n.title===oak.idea).id);
  await outline(b);
  await screen(b,'copy-phone');
  // Follow a link so the browser keeps the private copy in Back history.
  await b.goto(env.APP_ORIGIN+'/#space='+oak.id+'&library=maps');
  await activate(button(cards(b),'Open map'));
  await outline(b);

  const outside=await signedIn(outsider,320,640,'space='+oak.id+'&map='+oakMap.id);
  await outside.locator('#workspace-unavailable').waitFor();
  for(const hidden of [oak.name,oak.idea,river.name,river.idea])assert(!(await outside.locator('body').innerText()).includes(hidden));
  await fits(outside);
  await outside.close();

  await activate(a.locator('#community-review-sharing'));
  const review=a.locator('#sharing-review');
  await review.locator('li[data-map]').waitFor();
  assert((await review.innerText()).includes(oak.name));
  assert.equal(await review.locator('li[data-map]').count(),1);
  await activate(review.getByRole('button',{name:/^Make private/}));
  await review.locator('li[data-map]').waitFor({state:'hidden'});
  await a.keyboard.press('Escape');
  await b.reload();
  await ready(b,oak);
  const retained=snapshot(b,oak).maps.filter(m=>!m.unavailable);
  assert.deepEqual(retained.map(m=>m.id),[copy.id]);
  assert(retained[0].nodes.some(n=>n.title===oak.idea));
  await switchTo(a,river);
  await library(a);
  assert.equal(await a.locator('#library-search').inputValue(),'River only');
  await a.locator('#library-search').fill('');
  assert.equal(await cards(a).getAttribute('data-map'),riverMap.id);
  assert.equal(snapshot(a,river).maps[0].visibility,'private');

  // A second tab can access another group with the same identity. A change
  // of role invalidates its old permission revision without ending access.
  const narrow=await signedIn(guest,320,640,'space='+river.id+'&library=maps',b.context());
  await ready(narrow,river);
  await cleanLibrary(narrow);
  assert.equal(snapshot(narrow,river).maps.length,0);
  await screen(narrow,'empty-phone');
  await river.promote();
  await narrow.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await narrow.locator('#workspace-unavailable').waitFor();
  await activate(button(narrow,'Reopen community'));
  await ready(narrow,river);
  await narrow.close();
  assert.equal(await space(b).inputValue(),oak.id);

  // Even an unfinished form must not suppress an access check.
  await outline(b);
  await draft(b,'A draft left open when access changes');
  const denied=await signedIn(guest,320,640,'space='+oak.id+'&library=maps');
  await ready(denied,oak);
  await activate(button(denied,'Create map'));
  const unsaved='Do not save outside Oak Street';
  await denied.locator('#community-map-name').fill(unsaved);
  await busyMap(denied,oak);
  await oak.remove();
  await activate(denied.locator('#community-map-save'));
  await denied.locator('#workspace-unavailable').waitFor();
  assert(!calls.some(c=>c.page===denied&&c.method==='PUT'));
  assert(!(await denied.locator('body').innerText()).includes(unsaved));
  await denied.close();
  await b.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await b.locator('#workspace-unavailable').waitFor();
  assert(!(await b.locator('body').innerText()).includes(oak.idea));
  assert(!await b.locator('#child-title').isVisible());
  await activate(button(b,'Return to Harmonious beta'));
  await ready(b,beta);
  await b.goBack();
  await b.locator('#workspace-unavailable, #workspace-message').filter({hasText:/unavailable/i}).first().waitFor();
  for(const hidden of [oak.name,oak.idea,copy.name])assert(!(await b.locator('body').innerText()).includes(hidden));
  await switchTo(a,beta);
  const personal=await download(a);
  for(const hidden of [oak.name,river.name,oak.idea,river.idea,oakMap.id,riverMap.id,unfinished,principle,attached])
    assert(!personal.includes(hidden));
  assert(personal.includes(beta.idea));
  assert(!calls.some(c=>c.path==='/api/workspace'&&c.method==='PUT'));
  assert(!calls.some(c=>c.input?.includes(unfinished)));
  await checkMatchingNames(oak);
  assert.deepEqual(errors,[]);
  console.log('Community workspace isolation passed on desktop and phone.');
}finally{
  await browser.close();
  await db.close();
}
