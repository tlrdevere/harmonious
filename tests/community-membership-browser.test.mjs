import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,store,owner,guest,third,outsider,auth}=await membershipFixture();
const assets=await clientAssets(),errors=[];
const name='Neighborhood exchange',purpose='Compare ideas for making our neighborhood a better place to live.';
const dialog=page=>page.locator('#communities-dialog');
const menu=page=>page.locator('.account-menu > summary');
const button=(page,label,scope=dialog(page))=>scope.getByRole('button',{name:label,exact:true});
const member=(page,person)=>dialog(page).locator('[data-member-id]').filter({hasText:person.name});
const inviteRows=page=>dialog(page).locator('[data-invitation-id]');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});

// Each browser context is a different signed-in participant. Only intercept
// the transport and identity provider. The Worker and database decide access.
async function signedIn(person,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(url.pathname.startsWith('/api/communities'))assert.equal(url.search,'');
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    const request=new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()});
    const result=await handleAccountAPI(request,env,{store,auth:auth(person)});
    if(!result.ok)errors.push([person.name,url.pathname,result.status]);
    await route.fulfill({status:result.status,contentType:'application/json',body:await result.text()});
  });
  await page.goto(env.APP_ORIGIN+'/#library=maps');
  await menu(page).waitFor();
  return page;
}

async function ready(page,selector){
  const modal=page.locator('#communities-dialog:not([aria-busy])');
  await modal.locator(selector).waitFor();
  assert(await modal.evaluate(el=>{
    const rect=el.getBoundingClientRect(),focus=document.activeElement.getBoundingClientRect();
    return el.matches(':modal')&&el.contains(document.activeElement)&&rect.left>=0&&rect.right<=innerWidth
      &&focus.top>=0&&focus.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth;
  }),'Communities should keep focus inside and fit the viewport at '+selector);
}
async function activate(control){
  if(control.page().viewportSize().width<600)await control.tap();
  else await control.press('Enter');
}
async function screen(page,label){
  const dir=process.env.HARMONIOUS_COMMUNITY_SCREENSHOTS;
  if(!dir)return;
  await page.evaluate(()=>document.fonts.ready);
  const safe=await page.evaluate(()=>{
    const text=[document.body.innerText,...Array.from(document.querySelectorAll('input,textarea'),el=>el.value)].join('\n');
    return !/@|(?:[a-f0-9][\s-]*){32}/i.test(text);
  });
  assert(safe,'Only capture screens without email addresses or invitation codes');
  await page.screenshot({path:dir+'/'+label+'.png'});
}
async function open(page){
  await activate(menu(page));
  const trigger=page.locator('#account-communities');
  if(page.viewportSize().width<600)await trigger.tap();
  else{
    for(let i=0;i<12&&!await page.locator('#account-communities:focus').count();i++)await page.keyboard.press('Tab');
    assert(await trigger.evaluate(el=>el===document.activeElement),'Communities must be reachable by keyboard');
    await page.keyboard.press('Enter');
  }
  await ready(page,'#communities-list');
}
async function close(page){
  await page.keyboard.press('Escape');
  await dialog(page).waitFor({state:'hidden'});
  assert(await menu(page).evaluate(el=>el===document.activeElement));
}
async function openDetail(page){
  if(await dialog(page).isVisible())await close(page);
  await open(page);
  await activate(dialog(page).locator('[data-community-id]').filter({hasText:name}));
  await ready(page,'#community-detail');
}
async function enter(page,id,value){
  await ready(page,id);
  const field=dialog(page).locator(id);
  assert(await field.evaluate(el=>el===document.activeElement),'Focus should move to '+id);
  await field.fill(value);
}
async function invite(page,recipient){
  await activate(button(page,'Invite member'));
  await enter(page,'#community-email',recipient.email);
  assert.match(await dialog(page).innerText(),/expires in seven days[\s\S]*record after the code expires/);
  await activate(button(page,'Create invitation'));
  await ready(page,'#community-code[readonly]');
  const code=await page.locator('#community-code').inputValue();
  assert(/^[a-f0-9]{32}$/i.test(code.replace(/[\s-]/g,'')));
  await activate(button(page,'Done'));
  await ready(page,'#community-detail');
  assert.equal(await page.locator('#community-code').count(),0);
  assert.equal(await inviteRows(page).count(),1);
  const detail=await dialog(page).innerText();
  assert(!detail.includes(recipient.email)&&!detail.includes(code));
  await privateCode(page,code,recipient.email);
  return code;
}
async function privateCode(page,code,address){
  // Return a boolean only, even if a regression stores sensitive text.
  const clean=await page.evaluate(({code,address})=>{
    const state=JSON.stringify([location.href,history.state,localStorage,sessionStorage,document.cookie]);
    const compact=text=>text.toUpperCase().replace(/[\s-]/g,'');
    return !compact(state).includes(compact(code))&&!state.toLowerCase().includes(address);
  },{code,address});
  assert(clean,'Invitation details must stay out of browser storage, history and URLs');
}
async function review(page,code){
  await activate(button(page,'Enter invitation'));
  await enter(page,'#community-code',code);
  await activate(button(page,'Review invitation'));
}
async function join(page,code,inviter){
  await review(page,code);
  await ready(page,'#community-preview');
  const preview=await dialog(page).innerText();
  for(const expected of [name,purpose,inviter.name,'Joining shares none of your maps.'])assert(preview.includes(expected));
  assert.match(preview,/Past work until you delete it.*both sides.*Independent copies remain/);
  await activate(button(page,'Join'));
  await ready(page,'#community-detail');
  assert.equal(await dialog(page).locator('.community-role').innerText(),'Member');
  assert.equal(await dialog(page).locator('[data-member-id]').count(),0);
  assert(!await button(page,'Invite member').isVisible());
}
async function confirm(page,action,scope,next='#community-detail'){
  await activate(button(page,action,scope));
  await ready(page,'#community-confirm');
  if(['Archive community','Remove','Leave community'].includes(action)){
    assert.match(await dialog(page).locator('#community-effect').innerText(),/Past work.*both sides.*Independent copies/);
  }
  await activate(page.locator('#community-confirm'));
  await ready(page,next);
}
try{
  const a=await signedIn(owner,1280,900),b=await signedIn(guest,390,844);
  await open(a);
  await activate(button(a,'Create community'));
  await enter(a,'#community-name',name);
  await a.locator('#community-purpose').fill(purpose);
  await screen(a,'create-desktop');
  await activate(button(a,'Create community'));
  await ready(a,'#community-detail');
  assert.equal(await member(a,owner).locator('.community-role').innerText(),'Owner');
  assert(!await button(a,'Leave community').isVisible());

  await open(b);
  assert(!await button(b,'Create community').isVisible());
  assert(!(await dialog(b).innerText()).includes(name));
  const code=await invite(a,guest);
  const other=await signedIn(outsider,1280,800);
  await open(other);
  await review(other,code);
  await ready(other,'#communities-status');
  assert(/unavailable/i.test(await other.locator('#communities-status').innerText()));
  const denied=await dialog(other).innerText();
  for(const hidden of [name,purpose,owner.name,guest.email])assert(!denied.includes(hidden));
  assert.deepEqual(errors.splice(0),[[outsider.name,'/api/communities/preview',404]]);
  await other.close();

  // Looking at an invitation discloses the group to its recipient but does
  // not give them a membership, even if they close and reopen the dialog.
  await review(b,code);
  await ready(b,'#community-preview');
  await privateCode(b,code,guest.email);
  await screen(b,'invitation-phone');
  await close(b);
  await open(b);
  assert(!(await dialog(b).innerText()).includes(name));
  await join(b,code,owner);

  await openDetail(a);
  await confirm(a,'Make facilitator',member(a,guest));
  assert.equal(await member(a,guest).locator('.community-role').innerText(),'Facilitator');
  await openDetail(b);
  assert.equal(await dialog(b).locator('[data-member-id]').count(),0);
  await invite(b,third);
  await confirm(b,'Revoke',inviteRows(b));
  assert.equal(await inviteRows(b).count(),0);
  const c=await signedIn(third,320,640);
  await open(c);
  assert(!await button(c,'Create community').isVisible(),'Test account administration does not confer community privileges');
  await review(c,await invite(b,third));
  await ready(c,'#community-preview');
  await activate(button(c,'Decline'));
  await ready(c,'#communities-list');
  assert(!(await dialog(c).innerText()).includes(name));
  await openDetail(b);
  assert.equal(await inviteRows(b).count(),0);
  await join(c,await invite(b,third),guest);
  await openDetail(a);
  await screen(a,'members-desktop');
  // Demotion invalidates both the facilitator's open invitation form and
  // an earlier decision about that person in the owner's other window.
  const stale=await signedIn(owner,1280,900);
  await openDetail(stale);
  await activate(button(stale,'Remove',member(stale,guest)));
  await ready(stale,'#community-confirm');
  await activate(button(b,'Invite member'));
  await enter(b,'#community-email',outsider.email);
  await confirm(a,'Make member',member(a,guest));
  await activate(stale.locator('#community-confirm'));
  await ready(stale,'#communities-status');
  assert.deepEqual(errors.splice(0),[[owner.name,'/api/communities/remove',409]]);
  await stale.close();
  await activate(button(b,'Create invitation'));
  await ready(b,'#communities-status');
  assert.deepEqual(errors.splice(0),[[guest.name,'/api/communities/invite',409]]);
  assert.equal(await b.locator('#community-code').count(),0);
  await openDetail(b);
  assert(!await button(b,'Invite member').isVisible());
  const remove=button(a,'Remove',member(a,third));
  await activate(remove);
  await ready(a,'#community-confirm');
  await activate(button(a,'Cancel'));
  assert(await remove.evaluate(el=>el===document.activeElement),'Cancel should return to the same person');
  const listTab=await signedIn(third,390,844);
  await open(listTab);
  assert((await dialog(listTab).innerText()).includes(name));
  await confirm(a,'Remove',member(a,third));
  // A dialog normally pauses automatic workspace refresh. Returning to
  // this page still withdraws its stale detail without another button press.
  await c.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await ready(c,'#communities-list');
  assert(!(await dialog(c).innerText()).includes(name));
  await listTab.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await dialog(listTab).locator('[data-community-id]').waitFor({state:'hidden'});
  assert(!(await dialog(listTab).innerText()).includes(name));
  await listTab.close();
  await close(c);
  await open(c);
  assert(!(await dialog(c).innerText()).includes(name));
  await c.close();

  // Until the recipient accepts, only the original owner has control.
  await confirm(a,'Offer ownership',member(a,guest));
  assert.equal(await member(a,owner).locator('.community-role').innerText(),'Owner');
  await openDetail(b);
  await screen(b,'ownership-phone');
  await confirm(b,'Accept ownership');
  assert.equal(await member(b,guest).locator('.community-role').innerText(),'Owner');
  await openDetail(a);
  await confirm(a,'Leave community',undefined,'#communities-list');
  assert(!(await dialog(a).innerText()).includes(name));
  await openDetail(b);
  assert.equal(await dialog(b).locator('[data-member-id]').count(),1);
  await confirm(b,'Archive community',undefined,'#communities-list');
  assert(!(await dialog(b).innerText()).includes(name));
  assert(!await button(b,'Create community').isVisible());
  await close(b);

  delete env.COMMUNITY_MAPS;
  await a.reload();
  await activate(menu(a));
  assert.equal(await a.locator('#account-communities').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Community membership passed on desktop and phone for creation, invitations, roles, removal, transfer, departure and archive.');
}finally{
  await browser.close();
  await db.close();
}
