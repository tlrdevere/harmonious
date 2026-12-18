// The Phase 5 pilot. One continuous set of fictional identities and one
// disposable database. Simulate signed-in identities, the HTTP transport
// and busy saves. Use the controls for every invitation and workspace action.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,owner,guest,third,auth,store}=await membershipFixture(),assets=await clientAssets();
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const views=new Map(),errors=[],codes=[];
const oak='Oak Street',river='River Club',plan='Getting around',copyTitle='Ideas for my neighborhood';
const note='I want to know who is missing out on local services.';
const question='Who would benefit most from free bus rides?';
const reply='I’m thinking about people coming home from late shifts.';
const idea='Test free rides on two evening routes';
const riverText='Count birds along the west bank';
const use=el=>el.page().viewportSize().width<600?el.tap():el.press('Enter');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const press=(scope,name)=>use(button(scope,name));
const community=p=>p.locator('#communities-dialog:not([aria-busy])');
const inbox=p=>p.locator('#activity-dialog[open][aria-busy="false"]');
const panel=p=>p.locator('.discussion-popover');
const card=(p,id)=>p.locator('#library-results [data-map="'+id+'"]');
const maps=p=>views.get(p).workspace.maps;
const hash=p=>new URLSearchParams(new URL(p.url()).hash.slice(1));
const absent=(value,...words)=>{
  const text=JSON.stringify(value);
  for(const word of words)assert(word&&!text.includes(word),'Unexpected content from another audience');
};

async function signedIn(person,width,name){
  const phone=width<600;
  const p=await browser.newPage({viewport:{width,height:phone?844:960},hasTouch:phone,isMobile:phone,reducedMotion:'reduce'});
  p.setDefaultTimeout(18000);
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
    const text=await response.text();
    if(!response.ok)errors.push([url.pathname,response.status]);
    if(req.method()==='GET'&&url.pathname.endsWith('/workspace'))views.set(p,JSON.parse(text));
    await route.fulfill({status:response.status,body:text,contentType:'application/json'});
  });
  await p.goto(env.APP_ORIGIN+'/#library=maps');
  await ready(p,'');
  if(name){
    await use(p.locator('.account-menu > summary'));
    await use(p.locator('#change-display-name'));
    await p.locator('#display-name-value').fill(name);
    await use(p.locator('#display-name-save'));
    await p.locator('#display-name-dialog').waitFor({state:'hidden'});
    await p.reload();await ready(p,'');
    assert.equal(views.get(p).actor.name,name);
  }
  return p;
}
async function ready(p,id){
  await p.locator('#workspace-space:visible').waitFor();
  assert.equal(await p.locator('#workspace-space').inputValue(),id);
  assert.equal(hash(p).get('space')||'',id);
}
async function switchTo(p,name){
  const select=p.locator('#workspace-space');
  const id=name?await select.locator('option').filter({hasText:name}).getAttribute('value'):'';
  const load=p.waitForEvent('load');
  await select.selectOption(id);
  await load;await ready(p,id);
  return id;
}
async function reload(p){
  const id=hash(p).get('space')||'';
  await p.reload();
  await ready(p,id);
}
async function screen(p,name,control){
  if(control)await control.evaluate(el=>el.scrollIntoView({block:'end'}));
  await p.evaluate(()=>document.fonts.ready);
  if(p.viewportSize().width<600)await p.waitForTimeout(280);
  const clean=await p.evaluate(codes=>{
    const visible=Array.from(document.querySelectorAll('input,textarea')).filter(el=>el.getClientRects().length).map(el=>el.value);
    const text=[document.body.innerText,...visible].join(' ');
    const all=JSON.stringify([text,location.href,history.state,localStorage,sessionStorage]).replace(/[\s-]/g,'').toLowerCase();
    return !text.includes('@')&&!codes.some(code=>all.includes(code))&&document.documentElement.scrollWidth<=innerWidth+1&&
      [...document.querySelectorAll('dialog[open],.discussion-popover:not([hidden])')].every(e=>e.scrollWidth<=e.clientWidth+1);
  },codes);
  assert(clean,name+' must fit the screen and contain no addresses or codes');
  const dir=process.env.HARMONIOUS_PILOT_SCREENSHOTS;
  if(dir)await p.screenshot({path:dir+'/'+name+'.png'});
}
async function groups(p){
  await use(p.locator('.account-menu > summary'));
  await use(p.locator('#account-communities'));
  await community(p).locator('#communities-list').waitFor();
}
async function closeGroups(p){
  await p.keyboard.press('Escape');
  await p.locator('#communities-dialog').waitFor({state:'detached'});
  assert(await p.locator('.account-menu > summary').evaluate(el=>document.activeElement===el));
}
async function createGroup(p,name,purpose){
  await groups(p);
  await press(community(p),'Create community');
  await p.locator('#community-name').fill(name);
  await p.locator('#community-purpose').fill(purpose);
  await press(community(p),'Create community');
  await community(p).locator('#community-detail').waitFor();
}
async function invite(a,p,recipient,name,preview=false){
  await press(community(a),'Invite member');
  await a.locator('#community-email').fill(recipient.email);
  await press(community(a),'Create invitation');
  const code=await community(a).locator('#community-code[readonly]').inputValue();
  codes.push(code.replace(/[\s-]/g,'').toLowerCase());
  await press(community(a),'Done');
  await community(a).locator('#community-detail').waitFor();
  await groups(p);
  await press(community(p),'Enter invitation');
  await p.locator('#community-code').fill(code);
  await press(community(p),'Review invitation');
  const review=community(p).locator('#community-preview');
  await review.waitFor();
  const text=await community(p).innerText();
  for(const value of [name,owner.name,'Joining shares none','admin'])assert(text.includes(value));
  if(preview)await screen(p,'invitation');
  await press(community(p),'Join');
  await community(p).locator('#community-detail').waitFor();
  await closeGroups(p);
}
async function myMaps(p){
  if(!await p.locator('#library-workspace').isVisible())await use(p.locator('#discover-mode'));
  await press(p,'My maps');
}
async function newMap(p,name){
  if(name)await p.locator('#community-map-name').fill(name);
  await use(p.locator('#community-map-save'));
  await p.locator('#editor-main').waitFor();
  if(p.viewportSize().width>600)await use(p.locator('#presentation-outline'));
  await p.locator('#outline-map').waitFor();
  return p.locator('#map-select').inputValue();
}
// Keep real authorization and validation. Make every commit attempt within
// one request lose a race, regardless of the server's retry budget.
async function forceBusy(p,control){
  const original=store.saveCommunityWorkspace,attempts=[];
  store.saveCommunityWorkspace=async(actor,scope,revision,changes)=>{
    attempts.push(changes);
    throw Object.assign(Error('snapshot_changed'),{snapshotChanged:true});
  };
  const path='/api/communities/'+hash(p).get('space')+'/workspace';
  try{
    const response=p.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith(path));
    await use(control);
    assert.equal((await (await response).json()).code,'community_busy');
    assert.deepEqual(errors,[[path,409]]);
    errors.length=0;
    assert.equal(attempts.length,4);
    for(const attempt of attempts)assert.deepEqual(attempt.map(c=>c.id),attempts[0].map(c=>c.id));
    return attempts[0];
  }finally{store.saveCommunityWorkspace=original;}
}
async function busySave(p,name){
  const field=p.locator('#community-map-name'),save=p.locator('#community-map-save');
  await field.fill(name);
  const [attempt]=await forceBusy(p,save);
  const status=p.locator('#community-map-dialog [role=status]');
  await status.filter({hasText:'community is busy'}).waitFor();
  assert(await status.evaluate(el=>el===document.activeElement));
  assert.equal(await field.inputValue(),name);
  assert(await save.isEnabled());
  assert.equal(await save.innerText(),'Retry save');
  await screen(p,'retry');
  const id=await newMap(p);
  assert.equal(id,attempt.id);
  return id;
}
async function addMap(p,name,text,{busy=false}={}){
  await press(p,'Create map');
  const id=busy?await busySave(p,name):await newMap(p,name);
  await use(p.locator('#outline-map [data-outline-node="status"] [data-outline-action="add"]').first());
  await p.locator('#child-title').fill(text);
  const attempted=await forceBusy(p,p.locator('#child-submit'));
  const child=attempted.find(c=>c.kind==='map').value.nodes.find(n=>n.title===text);
  const retry=p.locator('#community-retry-save');
  await retry.waitFor();
  assert.equal(await p.locator('#title').inputValue(),text);
  await screen(p,'retry-node-'+p.viewportSize().width);
  const saved=p.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/workspace'));
  await use(retry);
  assert((await saved).ok());
  await retry.waitFor({state:'hidden'});
  await use(p.locator('.node-face-done'));
  await p.locator('#storage-status').filter({hasText:'All changes saved'}).waitFor();
  await reload(p);
  assert.equal(maps(p).filter(m=>m.name===name).length,1);
  assert.deepEqual(maps(p).find(m=>m.id===id&&m.visibility==='private').nodes.filter(n=>n.title===text).map(n=>n.id),[child.id]);
  return id;
}
async function activity(p,body){
  await use(p.locator('#activity-open'));
  const item=inbox(p).locator('.activity-item').filter({hasText:body});
  await item.waitFor({state:'attached'});
  const group=inbox(p).locator('.activity-group').filter({hasText:body});
  if(await group.count()&&!await group.evaluate(el=>el.open))await use(group.locator('summary'));
  await press(item,'Open activity');
  await panel(p).getByText(body,{exact:true}).first().waitFor();
  assert(hash(p).get('entry'));
}

try{
  const a=await signedIn(owner,1366),sam=await signedIn(guest,390,'Sam'),lee=await signedIn(third,1366,'Lee');
  const original=maps(sam).map(m=>[m.id,m.name]);
  assert(original.length);
  await createGroup(a,river,'Look after the river together.');
  await invite(a,sam,guest,river);
  await closeGroups(a);
  await switchTo(sam,river);
  const fieldNotes=await addMap(sam,'River walks',riverText,{busy:true});
  await switchTo(sam,'');

  await createGroup(a,oak,'Compare our ideas about how to get around the neighborhood.');
  await invite(a,sam,guest,oak,true);
  await invite(a,lee,third,oak);
  await closeGroups(a);
  const id=await switchTo(a,oak);
  await use(a.locator('#community-questionnaire-settings'));
  await use(a.locator('#community-questionnaire-confirm'));
  await a.locator('#library-questionnaire').waitFor();
  assert.equal(await switchTo(sam,oak),id);
  assert.equal(maps(sam).length,0);
  absent(views.get(sam),riverText,fieldNotes,...original.map(m=>m[0]));
  await screen(sam,'arrival');

  await use(sam.locator('#library-questionnaire'));
  await sam.locator('#community-map-name').fill(plan);
  await use(sam.locator('#community-map-save'));
  for(const [index,rating] of [[4,5],[9,3],[5,5],[6,3]])
    await sam.locator('#questionnaire-rating-'+index).selectOption(String(rating));
  const item=sam.locator('fieldset').filter({has:sam.locator('#questionnaire-rating-4')});
  await use(item.locator('summary'));
  await item.locator('textarea').fill(note);
  await forceBusy(sam,sam.locator('#questionnaire-submit'));
  await sam.locator('#questionnaire-dialog [role=alert]').filter({hasText:'community is busy'}).waitFor();
  assert.equal(await item.locator('textarea').inputValue(),note);
  assert.equal(await sam.locator('#questionnaire-rating-4').inputValue(),'5');
  await use(sam.locator('#questionnaire-submit'));
  await sam.locator('#questionnaire-skipped').waitFor();
  await screen(sam,'private');

  // Joining gives Lee no access to a submitted but still private map.
  assert.equal(await switchTo(lee,oak),id);
  assert.equal(maps(lee).length,0);
  const leeMap=await addMap(lee,'Moving around','The last bus leaves at nine.');
  await myMaps(lee);
  await press(card(lee,leeMap),'Share…');
  await use(lee.locator('#community-share-confirm'));
  await button(card(lee,leeMap),'Make private').waitFor();
  await reload(a);
  assert.deepEqual(maps(a).map(m=>m.id),[leeMap]);
  absent(views.get(a),plan,note,riverText);

  await use(sam.locator('#questionnaire-share'));
  const review=sam.locator('#community-share-dialog');
  for(const word of [oak,'Compass','note','answer','administrator'])assert((await review.innerText()).includes(word),word);
  await screen(sam,'share',sam.locator('#community-share-confirm'));
  await use(sam.locator('#community-share-confirm'));
  await review.waitFor({state:'hidden'});
  await use(sam.locator('#questionnaire-dismiss'));
  await sam.locator('#outline-map').waitFor();
  await press(lee,'Explore maps');
  await lee.locator('#discovery-compass').waitFor();
  await use(lee.locator('#discovery-compass'));
  const point=lee.locator('.compass-discovery .compass-point');
  await point.waitFor();
  await use(point);
  await use(lee.locator('.compass-answers summary'));
  assert((await lee.locator('.compass-discovery').innerText()).includes(note));
  await screen(lee,'compass');
  const shared=maps(lee).find(m=>m.name===plan);
  const claim=shared.nodes.find(n=>n.questionnaireItem===4);
  await use(lee.locator('#discovery-list'));

  // Use keyboard actions on the desktop Canvas and touch on phone Outline.
  await press(card(lee,shared.id),'Compare with my map');
  await lee.locator('#compare-map-a').selectOption(leeMap);
  await use(lee.locator('#start-comparison'));
  await lee.waitForURL(/[#&]comparison=/);
  await use(lee.locator('#presentation-canvas'));
  const frame=lee.locator('#compare-canvas [data-map-id="'+shared.id+'"][data-node-id="action"] .toggle');
  if(await frame.getAttribute('aria-expanded')==='false')await use(frame);
  await use(lee.locator('#compare-canvas [data-node-id="'+claim.id+'"] .node-main'));
  await press(panel(lee),'Ask a question');
  await press(panel(lee),'Request explanation');
  await panel(lee).locator('#interaction-comment').fill(question);
  assert((await panel(lee).locator('.interaction-audience').innerText()).includes('Sam'));
  await screen(lee,'question',button(panel(lee),'Send request'));
  await press(panel(lee),'Send request');
  await button(panel(lee),'Edit').first().waitFor();

  await activity(sam,question);
  await press(panel(sam),'Respond');
  await panel(sam).locator('input[value=answer]').check();
  await press(panel(sam),'Create a node in my map');
  await panel(sam).locator('#interaction-new-frame').selectOption('action');
  await panel(sam).locator('#interaction-new-title').fill(idea);
  await panel(sam).locator('#interaction-comment').fill(reply);
  const audience=await panel(sam).locator('.interaction-audience').innerText();
  for(const word of ['Lee',oak,'Transformative Action'])assert(audience.includes(word));
  const send=button(panel(sam),'Send response and add shared node');
  await screen(sam,'reply',send);
  const failed=await forceBusy(sam,send);
  const warning=panel(sam).locator('[role=alert]').filter({hasText:'community is busy'});
  await warning.waitFor();
  assert((await warning.innerText()).includes('Send response and add shared node'));
  assert.equal(await panel(sam).locator('#interaction-new-title').inputValue(),idea);
  assert.equal(await panel(sam).locator('#interaction-comment').inputValue(),reply);
  await use(send);
  await button(panel(sam),'Edit').first().waitFor();
  await activity(lee,reply);
  const link=lee.url(),thread=hash(lee).get('comparison'),entry=hash(lee).get('entry');
  await reload(lee);
  await panel(lee).getByText(reply,{exact:true}).first().waitFor();
  const added=maps(lee).find(m=>m.id===shared.id).nodes.find(n=>n.title===idea);
  assert.deepEqual(maps(lee).find(m=>m.id===shared.id).nodes.filter(n=>n.title===idea).map(n=>n.id),
    [failed.find(c=>c.kind==='map').value.nodes.find(n=>n.title===idea).id]);
  assert.deepEqual(views.get(lee).workspace.discussions.filter(d=>d.body===reply).map(d=>d.id),
    [failed.find(c=>c.kind==='discussion').id]);
  await press(panel(lee),'Show referenced node');
  await button(lee,'Back to conversation').waitFor();
  assert.equal(hash(lee).get('node'),added.id);
  await press(lee,'Back to conversation');
  await panel(lee).getByText(reply,{exact:true}).first().waitFor();
  assert.equal(hash(lee).get('entry'),entry);
  await press(panel(lee),'Close');

  // Even the organizer only sees the deliberately shared node.
  await reload(a);
  assert(maps(a).find(m=>m.id===shared.id).nodes.some(n=>n.title===idea));
  absent(views.get(a),thread,entry,reply,question,riverText);
  await use(a.locator('#activity-open'));
  assert.equal(await inbox(a).locator('.activity-item').count(),0);
  await press(inbox(a),'Close');
  await myMaps(lee);
  await press(lee,'Explore maps');
  await press(card(lee,shared.id),'Copy map');
  const copied=await newMap(lee,copyTitle);
  await reload(lee);
  const copy=maps(lee).find(m=>m.id===copied);
  assert(copy.visibility==='private'&&!copy.questionnaire&&copy.nodes.some(n=>n.title===idea&&n.id!==added.id));

  await press(panel(sam),'Close');
  await switchTo(sam,'');
  assert.deepEqual(maps(sam).map(m=>[m.id,m.name]),original);
  await groups(sam);
  await use(community(sam).locator('[data-community-id="'+id+'"]'));
  await press(community(sam),'Leave community');
  await screen(sam,'leave',community(sam).locator('#community-confirm'));
  await use(community(sam).locator('#community-confirm'));
  await community(sam).locator('#communities-list').waitFor();
  await press(community(sam),'Past work');
  await use(community(sam).locator('#past-memberships button').filter({hasText:oak}));
  await community(sam).locator('#past-work').waitFor();
  const past=await community(sam).innerText();
  assert(past.includes(note)&&past.includes(idea)&&past.includes('Read only'));
  absent(past,question,reply,riverText);
  await screen(sam,'past-work');
  await closeGroups(sam);
  await switchTo(sam,river);
  assert(maps(sam).some(m=>m.id===fieldNotes&&m.nodes.some(n=>n.title===riverText)));
  absent(views.get(sam),thread,shared.id,reply,idea);

  // A fresh document with the actual Activity destination must fail closed.
  const narrow=await signedIn(third,320);
  await narrow.goto(link.replace('/#','/index.html#'));
  await ready(narrow,id);
  absent(views.get(narrow),thread,entry,question,reply,shared.id);
  assert(maps(narrow).some(m=>m.id===copied&&m.nodes.some(n=>n.title===idea)));
  await use(narrow.locator('#activity-open'));
  assert.equal(await inbox(narrow).locator('.activity-item').count(),0);
  await press(inbox(narrow),'Close');
  await myMaps(narrow);
  await press(card(narrow,copied),'Open map');
  // The desktop Activity link carries its layout onto the phone.
  await use(narrow.locator('#presentation-outline'));
  await narrow.locator('#outline-map').waitFor();
  await press(narrow.locator('#outline-map'),'Expand all');
  const kept=narrow.locator('#outline-map').getByText(idea,{exact:true}).first();
  await kept.waitFor();
  await kept.evaluate(el=>el.scrollIntoView({block:'center'}));
  await screen(narrow,'copy');
  await reload(a);
  assert.deepEqual(maps(a).map(m=>m.id),[leeMap]);
  absent(views.get(a),note,idea,shared.id,copied,question,reply);
  assert.deepEqual(errors,[]);
  console.log('Oak Street pilot passed for busy saves, private entry, named sharing, Compass, a node conversation, independent copying, departure and old links.');
}finally{
  await browser.close();
  await db.close();
}
