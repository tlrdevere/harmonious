// Same two accounts, two invitation-only spaces and different answers.
// The browser uses the real Worker policy and a disposable local database.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {membershipFixture} from './community-membership-fixture.mjs';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {LOCAL_VERSION,QUESTIONNAIRE_CATALOG_CAPABILITY,RATING_LABELS} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,owner,guest,store,auth,env}=await membershipFixture(),assets=await clientAssets();
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const capabilities='community-membership-v1,community-workspace-v1,community-questionnaire-v1,'+QUESTIONNAIRE_CATALOG_CAPABILITY;
const errors=[],writes=[];
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});

async function api(person,path='',body,method=body?'POST':'GET'){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities}
  }),env,{store,auth:auth(person)});
  const value=await response.json();
  assert.equal(response.status,200,[person.name,path,value.error].join(' '));
  return value;
}
const command=(person,action,body)=>api(person,'/'+action,{actorId:person.id,...body});
const read=(person,g)=>api(person,'/'+g.id+'/workspace?'+new URLSearchParams(access(g)));
async function sharing(g,mapId,visibility){
  const expectedRevision=(await read(owner,g)).revisions[accountKey('map',mapId)];
  await api(owner,'/'+g.id+'/sharing',{...access(g),mapId,visibility,expectedRevision});
}
async function answer(person,g,name,rating,revision,shared=true){
  const {workspace,actor,ownedKeys,revisions}=await read(person,g);
  const own=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const before=new Map(own().map(r=>[accountKey(r.kind,r.id),r.value]));
  const map=createOwnedMap(workspace,{ownerId:actor.id,name});
  map.visibility='private';
  submitQuestionnaire(startQuestionnaire(map,LOCAL_VERSION),{1:{rating},2:{rating:4},3:{rating:5},4:{rating:3}});
  synchronizeIdeas(workspace,map);
  await api(person,'/'+g.id+'/workspace',{...access(g),changes:accountChanges(own(),before,revisions),questionnaireRevision:revision},'PUT');
  if(shared)await api(person,'/'+g.id+'/sharing',{...access(g),mapId:map.id,visibility:'shared',expectedRevision:1});
  return {id:map.id,name};
}
async function space(name,rating){
  const {communityId}=await command(owner,'create',{name,purpose:'Discuss local decisions.',requestId:crypto.randomUUID()});
  const membership=async person=>(await api(person)).communities.find(g=>g.id===communityId);
  const lead=await membership(owner);
  const {code}=await command(owner,'invite',{communityId,...access(lead),email:guest.email});
  const {invitationId}=await command(guest,'preview',{code});
  await command(guest,'join',{code,invitationId});
  const member=await membership(guest);
  const {questionnaireSetting:{revision}}=await api(owner,'/'+communityId+'/questionnaire',
    {...access(lead),enabled:true,version:LOCAL_VERSION,expectedRevision:0});
  const a=await answer(owner,lead,name+' east',rating,revision);
  const b=await answer(guest,member,name+' west',rating,revision);
  return {lead,member,a,b,revision,rating};
}

async function visit(group,width){
  const phone=width<600;
  const page=await browser.newPage({viewport:{width,height:phone?820:940},hasTouch:phone,isMobile:phone,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    if(req.method()!=='GET')writes.push([req.method(),url.pathname]);
    if(url.pathname.endsWith('/workspace')&&url.pathname!=='/api/communities/'+group.member.id+'/workspace')
      errors.push('Read outside the selected space');
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
      env,{store,auth:auth(guest)});
    if(!response.ok)errors.push([url.pathname,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  await page.goto(env.APP_ORIGIN+'/#space='+group.member.id+'&library=comparisons&browse=list');
  await page.locator('#discovery-groups').waitFor();
  assert.equal(await page.locator('#workspace-space').inputValue(),group.member.id);
  assert(!await page.locator('#pods-mode').isVisible());
  return page;
}

const dialog=p=>p.locator('#consensus-dialog');
const people=p=>dialog(p).locator('#consensus-people input[type=checkbox]');
const groups=p=>dialog(p).locator('#consensus-results .consensus-group');
const activate=el=>el.page().viewportSize().width<600?el.tap():el.press('Enter');
async function search(page,here,away,excluded=[]){
  const verifyScope=markup=>{
    for(const map of [away.a,away.b,...excluded])for(const value of [map.id,map.name])
      assert(!markup.includes(value),'Unexpected map in community discovery');
    assert(!markup.includes(away.lead.membershipId)&&!markup.includes(away.member.membershipId));
  };
  await page.locator('#library-list-order').selectOption('owner');
  const profiles=page.locator('.profile-map-group');
  await profiles.first().waitFor();
  assert.equal(await profiles.count(),2);
  const listings=await profiles.evaluateAll(rows=>rows.map(el=>el.innerHTML).join(''));
  for(const map of [here.a,here.b])assert(listings.includes(map.name));
  verifyScope(listings);
  await activate(page.locator('#discovery-groups'));
  const modal=dialog(page);
  await modal.waitFor();
  const form=modal.locator('#consensus-version');
  if(await form.inputValue()!==LOCAL_VERSION)await form.selectOption(LOCAL_VERSION);
  await people(page).first().waitFor({state:'attached'});
  assert.deepEqual((await people(page).evaluateAll(rows=>rows.map(r=>r.value))).sort(),
    [here.lead.membershipId,here.member.membershipId].sort());
  await activate(modal.locator('#consensus-run'));
  await groups(page).first().waitFor();
  assert.equal(await groups(page).count(),1);
  for(const person of [owner,guest])assert((await groups(page).innerText()).includes(person.name));
  // The same people answered the first question differently in each space.
  const pair=groups(page).locator('details.consensus-pair');
  await activate(pair.locator('summary'));
  const links=pair.locator('ol li').first().locator('button');
  await links.first().waitFor();
  assert.equal(await links.count(),2);
  for(const text of await links.allTextContents())assert(text.includes(RATING_LABELS[here.rating]));
  verifyScope(await modal.innerHTML());
  assert(await modal.evaluate(el=>el.matches(':modal')&&el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
}
async function cleared(page,group){
  await groups(page).first().waitFor({state:'detached'});
  await people(page).and(page.locator('[value="'+group.lead.membershipId+'"]')).waitFor({state:'detached'});
  const markup=await page.locator('#consensus-dialog,.profile-map-group').evaluateAll(all=>all.map(el=>el.innerHTML).join(''));
  for(const value of [group.a.name,group.a.id,group.lead.membershipId])
    assert(!markup.includes(value),'Withdrawn answers survived an access refresh');
}
const focus=p=>p.evaluate(()=>window.dispatchEvent(new Event('focus')));

try{
  const oak=await space('Oak Square',5),river=await space('River Park',1);
  const unshared=await answer(guest,oak.member,'Personal working copy',5,oak.revision,false);
  const mobile=await visit(oak,320);
  await search(mobile,oak,river,[unshared]);
  // Returning to a tab revalidates access even when the results are open.
  await sharing(oak.lead,oak.a.id,'private');
  await focus(mobile);
  await cleared(mobile,oak);
  await mobile.close();

  // A new account block invalidates existing evidence in the other space too.
  await sharing(oak.lead,oak.a.id,'shared');
  const desktop=await visit(river,1280);
  await search(desktop,river,oak,[unshared]);
  await store.block(owner.id,guest.id,true);
  await activate(desktop.locator('#consensus-refresh'));
  await cleared(desktop,river);
  await desktop.close();
  await store.block(owner.id,guest.id,false);

  // An older result must not open a withdrawn source even if the reader
  // stays in this tab and has not refreshed since the change.
  const stale=await visit(river,1280);
  await search(stale,river,oak,[unshared]);
  await sharing(river.lead,river.a.id,'private');
  const link=groups(stale).locator('ol li').first().getByRole('button',{name:new RegExp(owner.name)});
  await activate(link);
  await cleared(stale,river);
  const route=new URLSearchParams(new URL(stale.url()).hash.slice(1));
  assert.equal(route.get('space'),river.member.id);
  assert(!route.has('source'));
  await stale.close();

  const leaving=await visit(oak,1280);
  await search(leaving,oak,river,[unshared]);
  await command(owner,'remove',{communityId:oak.lead.id,...access(oak.lead),
    targetId:oak.member.membershipId,targetRevision:oak.member.permissionRevision});
  await focus(leaving);
  await leaving.locator('#workspace-unavailable').waitFor();
  assert.equal(await dialog(leaving).count(),0);
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log('Find groups kept membership identities, shared answers and access changes scoped in two communities without writing.');
}finally{
  await browser.close();
  await db.close();
}
