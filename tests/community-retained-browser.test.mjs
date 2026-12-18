import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {newId} from '../dist/workspace.mjs';
import {PILOT_VERSION,startQuestionnaire,saveQuestionnaireDraft} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,owner,guest,store,auth}=await membershipFixture(),assets=await clientAssets();
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const errors=[],requests=[],sessions=new Map();
const groupName='Oak Street',answer='Evening routes would help me get home from work.';
const draft='My public services questionnaire',other='A place to read',claim='A reading room could stay open after school.';
const capabilities='community-membership-v1, community-workspace-v1, community-questionnaire-v1, community-conversations-v1, community-safety-v1';
async function api(person,part='',body,method=body?'POST':'GET'){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+part,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':capabilities}
  }),env,{store,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,200,[method,part,data.error].join(' '));
  return data;
}
const command=(person,action,args)=>api(person,'/'+action,{actorId:person.id,...args});
const access=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const scope=g=>({communityId:g.id,...access(g)});
const read=(person,g)=>api(person,'/'+g.id+'/workspace?'+new URLSearchParams(access(g)));
async function join(oak){
  const {code}=await command(owner,'invite',{...scope(oak),email:guest.email});
  const {invitationId}=await command(guest,'preview',{code});
  await command(guest,'join',{code,invitationId});
  return (await api(guest)).communities[0];
}
async function seed(person,group,name,text){
  const {workspace,actor,ownedKeys,revisions}=await read(person,group);
  const own=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const baseline=new Map(own().map(r=>[accountKey(r.kind,r.id),r.value]));
  const map=createOwnedMap(workspace,{ownerId:actor.id,name});
  map.visibility='private';
  if(name===draft)saveQuestionnaireDraft(startQuestionnaire(map),{4:{rating:5,note:text}});
  else{
    const node=createChildStatement(map.nodes,'action',newId('node')).node;
    node.title=text;map.nodes.push(node);
  }
  synchronizeIdeas(workspace,map);
  await api(person,'/'+group.id+'/workspace',{...access(group),changes:accountChanges(own(),baseline,revisions),
    questionnaireRevision:name===draft?1:undefined},'PUT');
}
const dialog=page=>page.locator('#communities-dialog');
const button=(page,name)=>dialog(page).getByRole('button',{name,exact:true});
const use=control=>control.page().viewportSize().width<600?control.tap():control.press('Enter');
async function signedIn(person,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  sessions.set(page,person);
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    const request=new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()});
    const result=await handleAccountAPI(request,env,{store,auth:auth(sessions.get(page))});
    if(url.pathname.startsWith('/api/communities/retained/')){
      assert.equal(url.search,'');assert.equal(result.headers.get('cache-control'),'no-store');
      requests.push([url.pathname.split('/').pop(),result.status]);
    }else if(!result.ok)errors.push([url.pathname,result.status]);
    await route.fulfill({status:result.status,contentType:'application/json',body:await result.text()});
  });
  await page.goto(env.APP_ORIGIN+'/#library=maps');
  await page.locator('.account-menu > summary').waitFor();
  await use(page.locator('.account-menu > summary'));
  await page.locator('#account-communities').waitFor();
  await use(page.locator('#account-communities'));
  await ready(page,'#communities-list');
  return page;
}
async function ready(page,selector){
  const modal=page.locator('#communities-dialog:not([aria-busy])');
  await modal.locator(selector).waitFor();
  assert(await modal.evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)&&
    el.scrollWidth<=el.clientWidth&&el.clientWidth<=innerWidth&&document.documentElement.scrollWidth<=innerWidth),
    'Dialog must fit and retain focus at '+selector);
}
async function screen(page,label){
  const dir=process.env.HARMONIOUS_RETAINED_SCREENSHOTS;
  if(!dir)return;
  await page.evaluate(()=>document.fonts.ready);
  assert(!/@|(?:[a-f0-9][\s-]*){32}/i.test(await page.locator('body').innerText()));
  await page.screenshot({path:dir+'/'+label+'.png'});
}
const membership=(page,g)=>dialog(page).locator('#past-memberships button').filter({hasText:'#'+g.membershipId.slice(0,8).toUpperCase()});
const focus=page=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
async function past(page,group){
  await use(button(page,'Past work'));
  await ready(page,'#past-memberships');
  await use(membership(page,group));
  await ready(page,'#past-work');
  assert.equal(await dialog(page).locator('input,textarea,a,[contenteditable]').count(),0);
}
try{
  await command(owner,'create',{name:groupName,purpose:'Compare our ideas.',requestId:crypto.randomUUID()});
  const oak=(await api(owner)).communities[0],first=await join(oak);
  await api(owner,'/'+oak.id+'/questionnaire',{...access(oak),enabled:true,version:PILOT_VERSION,expectedRevision:0});
  await seed(owner,oak,'Organizing notes','Owner only');
  await seed(guest,first,draft,answer);

  const desktop=await signedIn(guest,1366,900);
  await use(dialog(desktop).locator('[data-community-id]'));
  await use(button(desktop,'Leave community'));
  await ready(desktop,'#community-confirm');
  assert.match(await dialog(desktop).locator('#community-effect').innerText(),/Past work until you delete it.*both sides.*Independent copies/);
  await use(desktop.locator('#community-confirm'));
  await ready(desktop,'#communities-list');
  await past(desktop,first);
  const prior=await dialog(desktop).innerText();
  for(const word of [draft,'Questionnaire draft',answer,'Strongly agree','Read only'])assert(prior.includes(word),word);
  assert(!prior.includes('Owner only'));
  assert.match(prior,/Closed conversations remain stored but neither person can open them/);
  await screen(desktop,'past-work');
  assert(await desktop.evaluate(value=>![location.href,history.state,localStorage,sessionStorage,document.cookie]
    .some(item=>JSON.stringify(item).includes(value)),answer));

  // A repeat admission is separate, even for the very same person and group.
  const next=await join(oak);
  assert.notEqual(next.membershipId,first.membershipId);
  assert(!(JSON.stringify(await read(guest,next))).includes(answer));
  await seed(guest,next,other,claim);
  await command(owner,'remove',{...scope(oak),targetId:next.membershipId,targetRevision:next.permissionRevision});
  const phone=await signedIn(guest,390,844);
  await use(button(phone,'Past work'));
  await ready(phone,'#past-memberships');
  assert.equal(await dialog(phone).locator('#past-memberships button').count(),2);
  await screen(phone,'past-list-phone');
  await use(membership(phone,first));
  await ready(phone,'#past-work');
  assert(!(await dialog(phone).innerText()).includes(claim));
  await screen(phone,'past-work-phone');
  const toggle=dialog(phone).locator('[aria-controls="past-map-0"]');
  await use(toggle);
  assert(!await dialog(phone).getByText(answer,{exact:true}).isVisible());
  await use(toggle);
  assert(await dialog(phone).getByText(answer,{exact:true}).isVisible());
  const remove=button(phone,'Delete past work');
  await use(remove);
  await ready(phone,'#past-delete-effect');
  assert((await dialog(phone).innerText()).includes(draft)&&!(await dialog(phone).innerText()).includes(other));
  assert.equal(await button(phone,'Delete permanently').getAttribute('aria-describedby'),'past-delete-effect');
  assert.match(await dialog(phone).locator('#past-delete-effect').innerText(),/drafts.*both sides.*other person’s replies.*Independent copies.*other memberships.*record of the membership and deletion/);
  await screen(phone,'past-delete-phone');
  await use(button(phone,'Cancel'));
  assert(await remove.evaluate(el=>document.activeElement===el));
  assert(!requests.some(([key])=>key==='delete'));
  await use(remove);
  await use(button(phone,'Delete permanently'));
  await ready(phone,'#past-memberships');
  assert.equal(await membership(phone,first).count(),0);
  assert.equal(await membership(phone,next).count(),1);
  assert.deepEqual(requests.filter(([key])=>key==='delete'),[['delete',200]]);

  // Deletion on the phone must invalidate the old desktop view on focus.
  await focus(desktop);
  await ready(desktop,'#past-memberships');
  assert(!(await desktop.locator('body').innerText()).includes(answer));
  await use(membership(phone,next));
  await ready(phone,'#past-work');
  assert((await dialog(phone).innerText()).includes(claim));
  assert(!(await dialog(phone).innerText()).includes(answer));
  sessions.set(phone,owner);
  await focus(phone);
  await dialog(phone).waitFor({state:'hidden'});
  assert(!(await phone.locator('body').innerText()).includes(claim));

  await command(owner,'archive',scope(oak));
  const narrow=await signedIn(owner,320,680);
  await past(narrow,oak);
  const mine=await dialog(narrow).innerText();
  assert(mine.includes('Owner only')&&!mine.includes(claim)&&!mine.includes(answer));
  assert.deepEqual(errors,[]);
  console.log('Former members can review and delete their own past work. Rejoining, removal, archive, narrow phones, stale tabs and account changes passed.');
}finally{
  await browser.close();await db.close();
}
