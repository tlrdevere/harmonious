import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {newId} from '../dist/workspace.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,owner,third:admin,store,auth}=await membershipFixture(),assets=await clientAssets();
env.MODERATION_ADMIN_ID=admin.id;
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const requests=[],errors=[],claim='Everyone should have a place to read after school.';
const identities=new WeakMap();
const question='Which streets are busiest after school?';
const caps='community-membership-v1, community-workspace-v1, community-questionnaire-v1, community-conversations-v1, community-safety-v1';
async function api(person,path='',input,method=input?'POST':'GET'){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities'+path,{
    method,body:input&&JSON.stringify(input),headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':caps}
  }),env,{store,auth:auth(person)});
  const result=await response.json();
  assert.equal(response.status,200,[path,result.error].join(' '));
  return result;
}
const command=(person,path,args)=>api(person,'/'+path,{actorId:person.id,...args});
const scope=({membershipId,permissionRevision})=>({membershipId,permissionRevision});
const view=(person,g)=>api(person,'/'+g.id+'/workspace?'+new URLSearchParams(scope(g)));
async function seed(person,g,title,text,shared=true){
  const {workspace,actor,ownedKeys,revisions}=await view(person,g);
  const owned=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const before=new Map(owned().map(r=>[accountKey(r.kind,r.id),r.value]));
  const map=createOwnedMap(workspace,{ownerId:actor.id,name:title});
  map.visibility='private';
  const node=createChildStatement(map.nodes,'status',newId('node')).node;
  node.title=text;map.nodes.push(node);synchronizeIdeas(workspace,map);
  await api(person,'/'+g.id+'/workspace',{...scope(g),changes:accountChanges(owned(),before,revisions)},'PUT');
  if(shared)await api(person,'/'+g.id+'/sharing',{...scope(g),mapId:map.id,visibility:'shared',expectedRevision:1});
  return {source:map.id,node:node.id};
}

async function inquire(g,from,to){
  const base='/'+g.id;
  const {comparisonThread}=await api(owner,base+'/comparisons',{...scope(g),aMapId:from.source,bMapId:to.source});
  const {workspace,actor,ownedKeys,revisions}=await view(owner,g);
  const owned=()=>ownedAccountRecords(workspace,actor.id,ownedKeys);
  const before=new Map(owned().map(r=>[accountKey(r.kind,r.id),r.value]));
  const entry=makeDiscussion(workspace,{comparisonId:comparisonThread.id,kind:'interaction',action:'request_explanation',
    target:{type:'node',mapId:to.source,nodeId:to.node},body:question,interaction:{mode:'inquiry',options:[]}},actor.id);
  workspace.discussions.push(entry);
  await api(owner,base+'/workspace',{...scope(g),changes:accountChanges(owned(),before,revisions),
    discussionAudience:{[comparisonThread.id]:{visibility:'shared',revision:revisions[accountKey('map',from.source)]}}},'PUT');
  return {space:g.id,layout:'outline',comparison:comparisonThread.id,view:'inquiry',entry:entry.id};
}

const use=el=>el.page().viewportSize().width<600?el.tap():el.press('Enter');
const dialog=page=>page.locator('#member-safety-dialog:not([aria-busy])');
async function safety(page){
  await use(page.locator('.account-menu > summary'));
  await use(page.locator('#member-safety'));
  await dialog(page).waitFor();
}
async function signedIn(person,width,route){
  const page=await browser.newPage({viewport:{width,height:width>600?900:844},isMobile:width<600,hasTouch:true,reducedMotion:'reduce'});
  identities.set(page,person);
  page.setDefaultTimeout(12000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const file=assets[url.pathname];
      return file?route.fulfill({body:file.body,contentType:file.type}):route.fulfill({status:404});
    }
    const current=identities.get(page);
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
      env,{store,auth:auth(current)});
    const body=await response.text();
    if(!response.ok&&!(url.pathname.endsWith('/moderation/inspect')&&response.status===404))errors.push([url.pathname,response.status]);
    requests.push({path:url.pathname,status:response.status,body,person:current});
    await route.fulfill({status:response.status,contentType:'application/json',body});
  });
  await page.goto(env.APP_ORIGIN+'/#'+new URLSearchParams(route));
  await page.locator('#workspace-space:visible').waitFor();
  return page;
}
async function screen(page,label){
  assert(await dialog(page).evaluate(d=>d.matches(':modal')&&d.scrollWidth<=d.clientWidth+1&&
    document.documentElement.scrollWidth<=innerWidth+1&&d.contains(document.activeElement)),label);
  const dir=process.env.HARMONIOUS_SAFETY_SCREENSHOTS;
  if(!dir)return;
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(250);
  assert(!/[@]/.test(await page.locator('body').innerText()));
  await page.screenshot({path:dir+'/'+label+'.png'});
}

try{
  const {communityId}=await command(owner,'create',{name:'Oak Street',purpose:'A place to meet.',requestId:crypto.randomUUID()});
  const oak=(await api(owner)).communities[0];
  const {code}=await command(owner,'invite',{communityId,...scope(oak),email:admin.email});
  const {invitationId}=await command(admin,'preview',{code});
  await command(admin,'join',{code,invitationId});
  const membership=(await api(admin)).communities[0];
  const shared=await seed(owner,oak,'Our library',claim);
  await seed(owner,oak,'Unpublished thoughts','Only Alice knows this.',false);
  const target=await seed(admin,membership,'Our town','A busy street can make it hard to walk.');
  const source={space:oak.id,...target};
  const conversation=await inquire(oak,shared,target);

  // A block from a shared node applies to both accounts, including when
  // one is a community owner and the other is the site administrator.
  const desktop=await signedIn(owner,1366,{...source,layout:'canvas'});
  const action='#reference-detail .member-safety-action';
  await use(desktop.locator(action));
  await dialog(desktop).locator('#safety-confirm-block').waitFor();
  assert.equal(await dialog(desktop).locator('#safety-report').count(),0);
  await use(dialog(desktop).getByRole('button',{name:'Cancel'}));
  // Cancel hides the dialog immediately. Safety ignores a new request
  // until the native close event removes the previous dialog.
  await desktop.locator('#member-safety-dialog').waitFor({state:'detached'});
  assert(!requests.some(r=>r.path.endsWith('/contacts/block')));
  await safety(desktop);
  await dialog(desktop).locator('#safety-search').fill(admin.name);
  await dialog(desktop).locator('#safety-matches button').waitFor();
  assert.equal(await desktop.locator('#safety-inspect-community').count(),0);
  await desktop.close();

  const other=await signedIn(admin,1366,conversation);
  const panel=other.locator('.discussion-popover');
  await panel.getByText(question,{exact:true}).first().waitFor();
  await panel.getByRole('button',{name:/Block member.*Message by Alice/}).first().waitFor();
  await use(other.locator('#activity-open'));
  const inbox=other.locator('#activity-dialog[open][aria-busy="false"]');
  await inbox.waitFor();
  assert((await inbox.textContent()).includes(question));

  const phone=await signedIn(owner,390,{...source,layout:'outline'});
  await use(phone.locator(action));
  const confirm=dialog(phone).locator('#safety-confirm-block');
  await confirm.waitFor();
  for(const term of [admin.name,'Harmonious','Oak Street','copies','admin'])assert((await dialog(phone).innerText()).includes(term));
  await screen(phone,'block-phone');
  await Promise.all([phone.waitForEvent('load'),use(confirm)]);
  await phone.locator('#workspace-space:visible').waitFor();
  assert.equal(await phone.locator('#workspace-space').inputValue(),oak.id);
  assert.equal(requests.filter(r=>r.path.endsWith('/contacts/block')&&r.status===200).length,1);
  assert(!JSON.stringify(await view(owner,oak)).includes(target.source));
  assert(!JSON.stringify(await view(admin,membership)).includes(claim));
  // The other person's existing inbox and comparison close on revalidation.
  await use(inbox.getByRole('button',{name:'Refresh',exact:true}));
  await other.locator('#activity-dialog .activity-item').first().waitFor({state:'detached'});
  assert(!(await inbox.textContent()).includes(question));
  assert.equal(await other.locator('#activity-open').getAttribute('data-unread'),'0');
  await use(inbox.getByRole('button',{name:'Close',exact:true}));
  await other.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await panel.getByText(question,{exact:true}).first().waitFor({state:'hidden'});
  await other.reload();
  await other.locator('#workspace-space:visible').waitFor();
  assert(!(await other.locator('body').innerText()).includes(question));
  await other.close();
  const normal=await signedIn(admin,1366,{space:oak.id,...shared,layout:'outline'});
  assert(!(await normal.locator('body').innerText()).includes(claim));
  await safety(normal);
  assert.equal(await normal.locator('#safety-inspect-community').count(),0);
  await normal.close();

  // Enter the audited read-only view from the personal Safety menu.
  const review=await signedIn(admin,1366,{library:'maps'});
  await safety(review);
  await use(dialog(review).locator('#safety-inspect-community'));
  const choose=dialog(review).getByRole('button',{name:/View shared maps in Oak Street/});
  await use(choose);
  const inspect=dialog(review).getByRole('button',{name:'Inspect Our library by Alice'});
  await inspect.waitFor();
  assert(!(await dialog(review).innerText()).includes('Unpublished thoughts'));
  await screen(review,'review-list');
  await use(inspect);
  await dialog(review).getByText(claim,{exact:true}).waitFor();
  assert.match(await dialog(review).innerText(),/Oak Street.*Our library.*Read only/s);
  assert.equal(await dialog(review).locator('a,input,textarea,select,button:not(#safety-close,#safety-inspect-back)').count(),0);
  await screen(review,'review');
  await use(review.locator('#safety-inspect-back'));
  await dialog(review).locator('.safety-inspect-map:focus').waitFor();
  await review.setViewportSize({width:320,height:844});
  await use(inspect);
  await dialog(review).getByText(claim,{exact:true}).waitFor();
  await screen(review,'review-phone');
  await use(review.locator('#safety-inspect-back'));
  await inspect.waitFor();

  // Withdraw while a previous result is still on screen. The server checks
  // again and the dialog clears all excerpts and the old search result.
  await api(owner,'/'+oak.id+'/sharing',{...scope(oak),mapId:shared.source,visibility:'private',expectedRevision:2});
  await use(inspect);
  await dialog(review).locator('#safety-status:not(:empty)').waitFor();
  assert.equal(requests.filter(r=>r.path.endsWith('/moderation/inspect')).at(-1).status,404);
  assert(!/Our library|place to read/.test(await dialog(review).innerText()));
  await use(review.locator('#safety-close'));
  assert(!JSON.stringify(await review.evaluate(()=>[location.href,history.state,sessionStorage,localStorage])).includes(claim));

  // A session change in a second window can happen without hiding this one.
  await api(owner,'/'+oak.id+'/sharing',{...scope(oak),mapId:shared.source,visibility:'shared',expectedRevision:3});
  const switching=await signedIn(admin,1366,{library:'maps'});
  await safety(switching);
  await use(dialog(switching).locator('#safety-inspect-community'));
  await use(dialog(switching).getByRole('button',{name:/View shared maps in Oak Street/}));
  await use(dialog(switching).getByRole('button',{name:'Inspect Our library by Alice'}));
  await dialog(switching).getByText(claim,{exact:true}).waitFor();
  identities.set(switching,owner);
  await switching.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await switching.locator('#member-safety-dialog').waitFor({state:'detached'});
  assert(!(await switching.locator('body').innerText()).includes(claim));
  assert(!requests.some(r=>r.body.includes('Only Alice knows this.')&&r.person===admin));
  assert(!requests.some(r=>r.path.includes('/moderation/')&&r.body.includes(question)));
  assert(!requests.some(r=>r.path.includes('report')));
  assert.equal((await db.query("select count(*)::integer n from harmonious_community_audit where action='moderation-inspect' and community_id=$1 and actor_id=$2",
    [oak.id,admin.id])).rows[0].n,3);
  assert.deepEqual(errors,[]);
  console.log('Community safety passed for node blocking, personal and community separation, read-only administration, withdrawal and audit.');
}finally{await browser.close();await db.close();}
