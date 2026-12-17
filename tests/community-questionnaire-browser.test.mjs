import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {PILOT_VERSION,questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,owner,guest,store,auth}=await membershipFixture();
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const assets=await clientAssets(),errors=[],views=new WeakMap();
const interrupt=new WeakMap();

// Use the normal admission flow. Invitations never leave the local fixture.
async function member(person,command='',params={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+(command?'/'+command:''),{
    method:command?'POST':'GET',headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':'community-membership-v1'},
    body:command?JSON.stringify({actorId:person.id,...params}):undefined
  }),env,{auth:auth(person),store});
  assert.equal(response.status,200,command);
  return response.json();
}
async function createGroup(name,purpose,facilitator=false){
  const {communityId}=await member(owner,'create',{name,purpose,requestId:crypto.randomUUID()});
  const current=async person=>(await member(person)).communities.find(c=>c.id===communityId);
  const {membershipId,permissionRevision}=await current(owner);
  const scope={communityId,membershipId,permissionRevision};
  const {code}=await member(owner,'invite',{...scope,email:guest.email});
  const {invitationId}=await member(guest,'preview',{code});
  await member(guest,'join',{code,invitationId});
  const record=await current(guest);
  const target={...scope,targetId:record.membershipId,targetRevision:record.permissionRevision};
  if(facilitator)await member(owner,'role',{...target,role:'facilitator'});
  return {id:communityId,name,remove:()=>member(owner,'remove',target)};
}
async function signedIn(person,group,width=1366,height=900){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const file=assets[url.pathname];
      return file?route.fulfill({body:file.body,contentType:file.type}):route.fulfill({status:404});
    }
    const drop=req.method()==='PUT'&&interrupt.get(page);
    if(drop)interrupt.delete(page);
    if(drop==='before')return route.abort('failed');
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
      env,{auth:auth(person),store});
    const body=await response.text();
    if(!response.ok)errors.push([url.pathname,response.status,JSON.parse(body).error]);
    if(drop==='after')return route.abort('failed');
    if(req.method()==='GET'&&url.pathname.endsWith('/workspace'))views.set(page,{path:url.pathname,...JSON.parse(body)});
    await route.fulfill({status:response.status,contentType:'application/json',body});
  });
  await page.goto(env.APP_ORIGIN+'/#space='+group.id+'&library=maps');
  await ready(page,group);
  return page;
}
async function ready(page,group){
  await page.locator('#workspace-space:visible').waitFor();
  assert.equal(await page.locator('#workspace-space').inputValue(),group.id);
  const data=views.get(page);
  assert.equal(data.path,'/api/communities/'+group.id+'/workspace');
  assert.equal(data.questionnaireSetting.version,PILOT_VERSION);
  return data.workspace.maps;
}
async function switchTo(page,group){
  const loaded=page.waitForEvent('load');
  await page.locator('#workspace-space').selectOption(group.id);
  await loaded;
  return ready(page,group);
}
async function reload(page,group){
  await page.reload();
  return ready(page,group);
}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const use=el=>el.page().viewportSize().width<600?el.tap():el.press('Enter');
const dialog=page=>page.locator('#questionnaire-dialog');
const mapCard=(page,id)=>page.locator('#library-results .library-card[data-map="'+id+'"]');
const points=page=>page.locator('.compass-discovery .compass-point');
const choose=(page,id,rating)=>page.locator('#questionnaire-rating-'+id).selectOption(String(rating));
const focus=page=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
async function screenshot(page,name){
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
    [...document.querySelectorAll('dialog[open],dialog[open] .questionnaire-content')].every(el=>el.scrollWidth<=el.clientWidth+1)),
    name+' must fit without horizontal scrolling');
  const dir=process.env.HARMONIOUS_QUESTIONNAIRE_SCREENSHOTS;
  if(!dir)return;
  await page.evaluate(()=>document.fonts.ready);
  if(page.viewportSize().width<600)await page.waitForTimeout(300);
  assert(!(await page.locator('body').innerText()).includes('@'));
  await page.screenshot({path:dir+'/'+name+'.png',fullPage:!await page.locator('dialog[open]').count()});
}
async function myMaps(page){
  if(!await page.locator('#library-workspace').isVisible())await use(page.locator('#discover-mode'));
  await use(button(page,'My maps'));
}
async function toggle(page,group,enabled){
  await use(page.locator('#community-questionnaire-settings'));
  const settings=page.locator('#community-questionnaire-dialog');
  assert((await settings.innerText()).includes(group.name));
  if(enabled&&page.viewportSize().width>600)await screenshot(page,'settings');
  await use(page.locator('#community-questionnaire-confirm'));
  await settings.waitFor({state:'hidden'});
  await page.locator('#library-questionnaire').waitFor({state:enabled?'visible':'hidden'});
}
async function start(page,group,name){
  await use(page.locator('#library-questionnaire'));
  const panel=page.locator('#community-map-dialog');
  assert((await panel.innerText()).includes(group.name));
  assert.match(await panel.innerText(),/private|only me/i);
  await page.locator('#community-map-name').fill(name);
  await use(page.locator('#community-map-save'));
  await page.locator('#questionnaire-rating-4').waitFor();
  assert(!await page.locator('#questionnaire-share').isVisible());
}
async function economics(page,rating,note){
  await choose(page,4,rating);
  await choose(page,9,3);
  const item=page.locator('fieldset').filter({has:page.locator('#questionnaire-rating-4')});
  await use(item.locator('summary'));
  await item.locator('textarea').fill(note);
}
async function social(page){
  await choose(page,5,5);
  await choose(page,6,3);
}
async function submit(page){
  await use(page.locator('#questionnaire-submit'));
  await page.locator('#questionnaire-skipped').waitFor();
  assert.match(await dialog(page).innerText(),/private/i);
  assert.doesNotMatch(await dialog(page).innerText(),/beta (participants|members)/i);
}
async function share(page,group){
  await use(page.locator('#questionnaire-share'));
  const panel=page.locator('#community-share-dialog');
  const body=await panel.innerText();
  for(const text of [group.name,'answer','note','Compass'])assert(body.includes(text),text+' should appear in the sharing review');
  if(page.viewportSize().width<600)await screenshot(page,'share-phone');
  await use(page.locator('#community-share-confirm'));
  await panel.waitFor({state:'hidden'});
  await page.locator('#questionnaire-share').filter({hasText:/Make private/i}).waitFor();
}
async function explore(page){
  await use(button(page,'Explore maps'));
  await page.locator('#discovery-list').waitFor();
}
async function compass(page){
  await use(page.locator('#discovery-compass'));
  await page.locator('.compass-discovery').waitFor();
  assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('browse'),'compass');
  assert(!await button(page,'Compare with my map').isVisible());
}
const title='My worldview';
const oakNote='I would start with the needs of my neighborhood.';
const riverNote='My priorities change when I consider the whole region.';
const bobNote='A different way of looking at this.';
try{
  const oak=await createGroup('Oak Street','Explore our neighborhood.');
  const river=await createGroup('River Club','Learn from each other.',true);
  const a=await signedIn(owner,oak);
  const b=await signedIn(guest,river,390,844);
  for(const page of [a,b])assert(!await page.locator('#library-questionnaire').isVisible());
  await toggle(a,oak,true);
  await screenshot(a,'library');
  await start(a,oak,title);
  await economics(a,5,oakNote);
  // Neither a missed request nor a lost acknowledgement should force the
  // author to close the form, retype the answer or save a second draft.
  for(const when of ['before','after']){
    interrupt.set(a,when);
    const failed=a.waitForEvent('requestfailed',request=>request.method()==='PUT');
    await use(a.locator('#questionnaire-save-draft'));
    await failed;
    await dialog(a).locator('.questionnaire-error').filter({hasText:'Your answers are still here'}).waitFor();
    assert.equal(await a.locator('#questionnaire-note-4').inputValue(),oakNote);
  }
  await use(a.locator('#questionnaire-save-draft'));
  await dialog(a).waitFor({state:'hidden'});
  const [draft]=await reload(a,oak);
  assert.equal(views.get(a).workspace.maps.length,1);
  assert.equal(draft.revision,2);
  assert.equal(draft.questionnaire.status,'draft');
  assert.equal(draft.visibility,'private');

  // A facilitator can start a different pilot without gaining access to
  // anyone's private answers. Both pilots may have a map of the same name.
  assert.equal(views.get(b).questionnaireSetting.enabled,false);
  await toggle(b,river,true);
  await switchTo(a,river);
  await start(a,river,title);
  await economics(a,1,riverNote);
  await social(a);
  await submit(a);
  assert.match(await dialog(a).innerText(),/Economic 5 .*Social 5/);
  await use(a.locator('#questionnaire-dismiss'));
  const [other]=await reload(a,river);
  assert.equal(other.visibility,'private');
  assert.notEqual(other.id,draft.id);
  assert.equal(questionnaireAnswers(other)[4].note,riverNote);
  await explore(b);
  await compass(b);
  assert.equal(await points(b).count(),0);
  assert.deepEqual(views.get(b).workspace.maps,[]);
  assert(!JSON.stringify(views.get(b)).includes(riverNote));

  await switchTo(b,oak);
  assert(!await b.locator('#community-questionnaire-settings').isVisible());
  assert(!JSON.stringify(views.get(b)).includes(oakNote));
  await start(b,oak,'Looking ahead');
  await screenshot(b,'intake-phone');
  await economics(b,5,bobNote);
  await social(b);
  await submit(b);
  await share(b,oak);
  await use(b.locator('#questionnaire-dismiss'));
  await b.locator('#outline-map').waitFor();
  await myMaps(b);

  // Disabling starts keeps prior results visible and allows existing drafts
  // to resume, submit privately, and later be shared by a separate choice.
  const active=await switchTo(a,oak);
  assert(active.some(map=>map.visibility==='shared'&&map.questionnaire?.status==='submitted'));
  assert(!JSON.stringify(active).includes(riverNote));
  await myMaps(a);
  assert(!await button(mapCard(a,draft.id),'Share…').isVisible());
  await toggle(a,oak,false);
  await reload(a,oak);
  assert(!await a.locator('#library-questionnaire').isVisible());
  await use(button(mapCard(a,draft.id),'Resume questionnaire'));
  assert.equal(await a.locator('#questionnaire-rating-4').inputValue(),'5');
  assert.equal(await a.locator('#questionnaire-note-4').inputValue(),oakNote);
  await submit(a);
  assert.equal(await dialog(a).locator('.compass-point').count(),0);
  await reload(b,oak);
  assert(!await b.locator('#library-questionnaire').isVisible());
  assert(!JSON.stringify(views.get(b)).includes(oakNote));
  await share(a,oak);
  await explore(b);
  await mapCard(b,draft.id).waitFor();
  await compass(b);
  assert.equal(await points(b).count(),1);
  assert.equal(await b.locator('.compass-map-choice').count(),1);
  assert(!(await b.locator('.compass-discovery').innerText()).includes(title));

  await use(a.locator('#questionnaire-skipped'));
  assert((await a.locator('#questionnaire-audience').innerText()).includes(oak.name));
  assert.equal(await a.locator('#questionnaire-rating-4').count(),0);
  await social(a);
  await use(a.locator('#questionnaire-add-answers'));
  await a.locator('#questionnaire-change-4').waitFor();
  await focus(b);
  await points(b).filter({hasText:'2'}).waitFor();
  assert.equal(await points(b).count(),1);

  // Bob's screen still shows the old group. Selecting that marker must
  // recheck both maps before offering either name or opening answers.
  await use(a.locator('#questionnaire-share'));
  await a.locator('#questionnaire-share').filter({hasText:/Share…/}).waitFor();
  const choices=b.locator('.compass-detail h3').filter({hasText:'Maps at this point'});
  await use(points(b).filter({hasText:'2'}));
  await choices.waitFor();
  assert.equal(await b.locator('.compass-map-choice').count(),1);
  assert.equal(await b.locator('.compass-answers').count(),0);
  assert(!(await b.locator('.compass-discovery').innerText()).includes(title));
  assert(!JSON.stringify(views.get(b)).includes(draft.id));
  await use(button(b,'All plotted maps'));
  await b.locator('.compass-detail h3').filter({hasText:'Plotted maps'}).waitFor();
  await share(a,oak);
  await focus(b);
  await points(b).filter({hasText:'2'}).waitFor();
  await use(points(b));
  await choices.waitFor();
  assert.equal(await b.locator('.compass-map-choice').count(),2);
  await screenshot(b,'coincident-phone');
  await use(b.locator('.compass-map-choice').filter({hasText:title}));
  await use(b.locator('.compass-answers summary'));
  await b.locator('.compass-answers').getByText(oakNote,{exact:true}).waitFor();
  // The Compass passes the exact selected map to the comparison chooser,
  // even with coincident points. Cancel returns to the same open answers.
  await use(button(b,'Compare with my map'));
  await b.locator('#comparison-map-setup').waitFor();
  assert.equal(await b.locator('#compare-map-b').inputValue(),draft.id);
  assert(await b.locator('#compare-map-b').isDisabled());
  assert.equal(await b.locator('#compare-map-a option:not([value=""])').count(),1);
  await use(b.locator('#cancel-comparison-setup'));
  await b.locator('.compass-answers').getByText(oakNote,{exact:true}).waitFor();
  assert.equal(views.get(b).workspace.comparisonThreads.length,0);

  // The revised rating splits the points. Refresh the open reader and
  // inspect the two independent sets of answer nodes after returning.
  await use(a.locator('#questionnaire-change-4'));
  assert((await a.locator('#questionnaire-audience').innerText()).includes(oak.name));
  await choose(a,4,3);
  await use(a.locator('#questionnaire-edit-save'));
  await a.locator('#questionnaire-change-4').waitFor();
  await focus(b);
  await b.locator('.compass-coordinates').filter({hasText:'Economic 0.0'}).waitFor();
  assert.equal(await points(b).count(),2);
  assert(await b.locator('.compass-answers').getByText(oakNote,{exact:true}).isVisible());
  await b.setViewportSize({width:320,height:640});
  await screenshot(b,'answers-phone');
  await use(a.locator('#questionnaire-dismiss'));
  await a.locator('#viewport').waitFor();
  await myMaps(a);
  await explore(a);
  await a.setViewportSize({width:1366,height:1240});
  await compass(a);
  await use(a.locator('.compass-map-choice').filter({hasText:'Looking ahead'}));
  await a.locator('.compass-answers').waitFor();
  await screenshot(a,'compass');
  const selected=views.get(a).workspace.maps.find(m=>m.id===draft.id);
  assert.equal(questionnaireAnswers(selected)[4].rating,3);
  assert.equal(scoreQuestionnaire(questionnaireAnswers(selected)).x,0);
  assert(!JSON.stringify(views.get(a)).includes(riverNote));

  // A copy can preserve the wording and notes without assigning Bob's
  // position to Alice, even when she later shares that independent copy.
  const source=views.get(a).workspace.maps.find(m=>m.name==='Looking ahead');
  await use(a.locator('#discovery-list'));
  await use(button(mapCard(a,source.id),'Copy map'));
  const copiedName='Ideas to revisit';
  await a.locator('#community-map-name').fill(copiedName);
  await use(a.locator('#community-map-save'));
  await a.locator('#map-heading').filter({hasText:copiedName}).waitFor();
  const copy=(await reload(a,oak)).find(m=>m.name===copiedName);
  assert.equal(copy.visibility,'private');
  assert(!copy.questionnaire);
  assert(copy.nodes.some(n=>n.details===bobNote));
  await myMaps(a);
  await use(button(mapCard(a,copy.id),'Share…'));
  await use(a.locator('#community-share-confirm'));
  await button(mapCard(a,copy.id),'Make private').waitFor();
  await explore(a);
  await mapCard(a,copy.id).waitFor();
  await compass(a);
  assert.equal(await points(a).count(),2);
  assert.equal(await a.locator('.compass-map-choice').count(),2);
  assert(!(await a.locator('.compass-discovery').innerText()).includes(copiedName));

  // The reader has Alice's answers open when the share is withdrawn.
  await myMaps(a);
  await use(button(mapCard(a,draft.id),'Make private'));
  await button(mapCard(a,draft.id),'Share…').waitFor();
  await focus(b);
  await b.locator('.compass-answers').waitFor({state:'detached'});
  assert.equal(await points(b).count(),1);
  assert.equal(await b.locator('.compass-map-choice').count(),1);
  assert(!JSON.stringify(views.get(b)).includes(oakNote));
  await b.locator('#library-search').fill(title);
  assert.equal(await points(b).count(),0);
  assert(!JSON.stringify(views.get(b)).includes(draft.id));
  const [stillPrivate]=await switchTo(a,river);
  assert.deepEqual(stillPrivate,other);
  assert.equal(questionnaireAnswers(stillPrivate)[4].rating,1);
  assert.equal(scoreQuestionnaire(questionnaireAnswers(stillPrivate)).x,5);
  assert.notEqual(selected.nodes.find(n=>n.questionnaireItem===4).id,stillPrivate.nodes.find(n=>n.questionnaireItem===4).id);
  await oak.remove();
  await focus(b);
  await b.locator('#workspace-unavailable').waitFor();
  assert(!(await b.locator('body').innerText()).includes(bobNote));

  // There need not be any ordinary nodes for an independent copy. A
  // Philosophy-only answer survives as wording without its original rating.
  await myMaps(a);
  const fourth='A principle to revisit',wording='Privacy matters in a shared space.';
  await start(a,river,fourth);
  await choose(a,6,4);
  const field=a.locator('fieldset').filter({has:a.locator('#questionnaire-rating-6')});
  await use(field.locator('summary'));
  await field.locator('textarea').fill(wording);
  await submit(a);
  await share(a,river);
  const c=await signedIn(guest,river,320,640);
  await explore(c);
  const [principle]=views.get(c).workspace.maps;
  assert.equal(principle.name,fourth);
  await use(button(mapCard(c,principle.id),'Copy map'));
  await c.locator('#community-map-name').fill('My own principle');
  await use(c.locator('#community-map-save'));
  await c.locator('#map-heading').filter({hasText:'My own principle'}).waitFor();
  const own=(await reload(c,river)).find(m=>m.name==='My own principle');
  assert.equal(own.visibility,'private');
  assert(!own.questionnaire);
  assert(!own.nodes.some(n=>n.parent!==null));
  const copied=own.philosophyNodes.find(n=>n.details===wording);
  assert(copied&&!('questionnaireRating' in copied)&&!('questionnaireItem' in copied));
  assert.notEqual(copied.id,principle.philosophyNodes.find(n=>n.details===wording).id);
  assert.deepEqual(errors,[]);
  console.log('Community questionnaires passed for optional starts, draft resumption, distinct answers, named sharing, Compass points and withdrawal on desktop and phone.');
}catch(error){
  console.error('Community questionnaire errors',errors);
  throw error;
}finally{
  await browser.close();
  await db.close();
}
