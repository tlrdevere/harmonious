import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {LOCAL_VERSION,PILOT_VERSION} from '../dist/questionnaire-catalog.mjs';

// The Worker and its disposable database see the ordinary settings, workspace
// and invitation requests. No real browser session or email is used.
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const {db,env,owner,guest,store,auth}=await membershipFixture(),assets=await clientAssets();
const views=new WeakMap(),errors=[],conflicts=[];
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const use=control=>control.page().viewportSize().width<600?control.tap():control.press('Enter');
const card=(p,id)=>p.locator('#library-results [data-map="'+id+'"]');
const maps=p=>views.get(p).workspace.maps;
const settings=p=>p.locator('#community-questionnaire-dialog');
const result=p=>p.locator('#questionnaire-dialog');
const note='Only the people affected should decide this.';
const title='A voice in decisions';

async function member(person,command='',params={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+(command?'/'+command:''),{
    method:command?'POST':'GET',headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':'community-membership-v1'},
    body:command?JSON.stringify({actorId:person.id,...params}):undefined
  }),env,{auth:auth(person),store});
  assert.equal(response.status,200,command);
  return response.json();
}
async function group(name){
  const {communityId}=await member(owner,'create',{name,purpose:'Discuss local choices.',requestId:crypto.randomUUID()});
  const current=async person=>(await member(person)).communities.find(c=>c.id===communityId);
  const {membershipId,permissionRevision}=await current(owner);
  const scope={communityId,membershipId,permissionRevision};
  async function join(){
    const {code}=await member(owner,'invite',{...scope,email:guest.email});
    const {invitationId}=await member(guest,'preview',{code});
    await member(guest,'join',{code,invitationId});
    return current(guest);
  }
  const record=await join();
  return {id:communityId,join,record,remove:()=>member(owner,'remove',{...scope,targetId:record.membershipId,targetRevision:record.permissionRevision})};
}
async function signedIn(person,community,width){
  const p=await browser.newPage({viewport:{width,height:width<600?760:940},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const file=assets[url.pathname];
      return file?route.fulfill({body:file.body,contentType:file.type}):route.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
      env,{auth:auth(person),store});
    const body=await response.text();
    if(!response.ok){
      if(url.pathname.endsWith('/questionnaire')&&response.status===409)conflicts.push(JSON.parse(body).error);
      else errors.push([url.pathname,response.status,JSON.parse(body).error]);
    }
    if(req.method()==='GET'&&url.pathname.endsWith('/workspace'))views.set(p,JSON.parse(body));
    await route.fulfill({status:response.status,contentType:'application/json',body});
  });
  await p.goto(env.APP_ORIGIN+'/#space='+community.id+'&library=maps');
  await p.locator('#workspace-space:visible').waitFor();
  assert.equal(await p.locator('#workspace-space').inputValue(),community.id);
  return p;
}
async function myMaps(p){
  if(!await p.locator('#library-workspace').isVisible())await use(p.locator('#discover-mode'));
  await use(button(p,'My maps'));
}
async function reload(p){
  await p.reload();
  await p.locator('#workspace-space:visible').waitFor();
  await myMaps(p);
}
async function select(p,version,label){
  await use(p.locator('#community-questionnaire-settings'));
  await p.getByLabel('Questionnaire for new maps').selectOption(version);
  assert.equal(await p.locator('#community-questionnaire-confirm').innerText(),label);
  assert(await settings(p).evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.clientWidth<=innerWidth));
  if(version===LOCAL_VERSION)assert.match(await p.locator('#community-questionnaire-summary').innerText(),/4 statements.*without a score/);
}
async function saveSetting(p){
  await use(p.locator('#community-questionnaire-confirm'));
  await settings(p).waitFor({state:'hidden'});
}
async function begin(p){
  await use(p.locator('#library-questionnaire'));
  await p.locator('#community-map-name').fill(title);
  await use(p.locator('#community-map-save'));
  await p.locator('#questionnaire-rating-4').waitFor();
}
async function exitDialog(p){
  await use(p.locator('#questionnaire-dismiss'));
  await result(p).waitFor({state:'hidden'});
  await myMaps(p);
}
try{
  const oak=await group('Oak Square'),river=await group('Riverbank');
  const a=await signedIn(owner,oak,1366);
  await select(a,PILOT_VERSION,'Enable questionnaire');
  await saveSetting(a);
  const stale=await signedIn(owner,oak,320);
  await select(stale,PILOT_VERSION,'Disable new starts');
  const b=await signedIn(guest,oak,390);
  assert(!await b.locator('#community-questionnaire-settings').isVisible());
  await begin(b);
  await b.locator('#questionnaire-rating-4').selectOption('2');
  await use(b.locator('#questionnaire-save-draft'));
  await result(b).waitFor({state:'hidden'});
  await reload(b);
  const [pilot]=maps(b);
  assert.equal(pilot.questionnaire.version,PILOT_VERSION);

  // An old settings dialog cannot pause the new version. A member cannot
  // accidentally start a replacement with the same map name and stale consent.
  await use(b.locator('#library-questionnaire'));
  await b.locator('#community-map-name').fill(title);
  await select(a,LOCAL_VERSION,'Switch questionnaire');
  await saveSetting(a);
  await use(stale.locator('#community-questionnaire-confirm'));
  await settings(stale).getByRole('status').filter({hasText:'settings changed'}).waitFor();
  assert.equal(conflicts.length,1);
  assert.equal(views.get(stale).questionnaireSetting.version,LOCAL_VERSION);
  await stale.close();
  await use(b.locator('#community-map-save'));
  await b.locator('#community-map-dialog [role=status]').filter({hasText:'settings changed'}).waitFor();
  await reload(b);
  assert.deepEqual(maps(b),[pilot]);

  await begin(b);
  assert.equal(await result(b).locator('select').count(),4);
  await b.locator('#questionnaire-rating-4').selectOption('5');
  const field=result(b).locator('fieldset').filter({has:b.locator('#questionnaire-rating-4')});
  await use(field.locator('summary'));
  await field.locator('textarea').fill(note);
  await use(b.locator('#questionnaire-save-draft'));
  await result(b).waitFor({state:'hidden'});
  await reload(b);
  const local=maps(b).find(m=>m.questionnaire.version===LOCAL_VERSION);
  assert(local&&local.id!==pilot.id&&local.name===pilot.name);
  assert((await card(b,local.id).innerText()).includes('Local participation'));
  assert(!JSON.stringify(views.get(a)).includes(note));

  await select(a,LOCAL_VERSION,'Disable new starts');
  await saveSetting(a);
  await reload(b);
  assert(!await b.locator('#library-questionnaire').isVisible());
  await use(button(card(b,local.id),'Resume questionnaire'));
  assert.equal(await b.locator('#questionnaire-note-4').inputValue(),note);
  await use(b.locator('#questionnaire-submit'));
  await b.locator('#questionnaire-skipped').waitFor();
  assert.equal(await result(b).locator('.compass-chart').count(),0);
  await use(b.locator('#questionnaire-skipped'));
  await b.locator('#questionnaire-rating-2').selectOption('3');
  await use(b.locator('#questionnaire-add-answers'));
  await b.locator('#questionnaire-change-2').waitFor();
  await use(b.locator('#questionnaire-share'));
  assert.doesNotMatch(await b.locator('#community-share-dialog').innerText(),/Compass/);
  await use(b.locator('#community-share-confirm'));
  await b.locator('#questionnaire-share').filter({hasText:'Make private'}).waitFor();
  await exitDialog(b);
  await use(button(a,'Explore maps'));
  await card(a,local.id).waitFor();
  assert.equal(maps(a).length,1);
  assert(!await a.locator('#discovery-compass').isVisible());
  const other=await signedIn(guest,river,390);
  assert.deepEqual(maps(other),[]);
  assert(!JSON.stringify(views.get(other)).includes(note));
  await other.close();

  // The paused pilot draft remains its own questionnaire. It can be
  // completed and shared while new starts are paused for Local participation.
  await use(button(card(b,pilot.id),'Resume questionnaire'));
  assert.equal(await b.locator('#questionnaire-rating-4').inputValue(),'2');
  for(const id of [5,6,9])await b.locator('#questionnaire-rating-'+id).selectOption('3');
  await use(b.locator('#questionnaire-submit'));
  await result(b).locator('.compass-point').waitFor();
  await use(b.locator('#questionnaire-share'));
  await use(b.locator('#community-share-confirm'));
  await b.locator('#questionnaire-share').filter({hasText:'Make private'}).waitFor();
  await exitDialog(b);
  await myMaps(a);
  await use(button(a,'Explore maps'));
  await card(a,pilot.id).waitFor();
  assert.equal(maps(a).length,2);
  await use(a.locator('#discovery-compass'));
  await a.locator('.compass-discovery .compass-point').waitFor();
  assert.equal(await a.locator('.compass-map-choice').count(),1);
  assert(!((await a.locator('.compass-discovery').innerText()).includes(note)));

  await use(button(card(b,pilot.id),'Make private'));
  await button(card(b,pilot.id),'Share…').waitFor();
  await a.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await card(a,local.id).waitFor();
  assert(!await a.locator('#discovery-compass').isVisible());
  assert(!JSON.stringify(views.get(a)).includes(pilot.id));

  await b.close();
  await oak.remove();
  const next=await oak.join();
  assert.notEqual(oak.record.membershipId,next.membershipId);
  const rejoined=await signedIn(guest,oak,390);
  assert.deepEqual(maps(rejoined),[]);
  assert(!JSON.stringify(views.get(rejoined)).includes(note));

  // The signed-in owner can still identify both versions in the old
  // membership without importing answers into the new one.
  const switched=rejoined.waitForEvent('load');
  await rejoined.locator('#workspace-space').selectOption('');
  await switched;
  await use(rejoined.locator('.account-menu > summary'));
  await use(rejoined.locator('#account-communities'));
  await use(button(rejoined,'Past work'));
  await use(rejoined.locator('#past-memberships button').filter({hasText:'Oak Square'}));
  const past=rejoined.locator('#past-work');
  await past.waitFor();
  const localToggle=past.locator('button').filter({hasText:'Local participation'});
  if(await localToggle.getAttribute('aria-expanded')==='false')await use(localToggle);
  assert((await past.innerText()).includes('U.S. worldview questionnaire'));
  assert((await past.innerText()).includes(note));
  assert((await past.innerText()).includes('Strongly agree'));
  assert.equal(await past.locator('input,textarea,select').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Community versions passed for stale settings, paused starts, same-name drafts, isolated groups, map-only answers, Compass withdrawal, rejoining and past work.');
}catch(error){
  console.error('Community version request errors',errors);
  throw error;
}finally{
  await browser.close();
  await db.close();
}
