import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {memoryStore,view} from './accounts.test.mjs';

// Model a fresh installation. Only the identity provider and persistence
// are simulated. Neither member has an existing session, profile or map.
const assets=await clientAssets(),store=memoryStore(),errors=[];
const users=new Map(),codes=new Map(),sessions=new Map(),writes=[];
const provider=async(url,options)=>{
  const path=new URL(url).pathname,body=options.body&&JSON.parse(options.body);
  if(path==='/auth/v1/otp'){
    if(body.create_user&&!users.has(body.email))users.set(body.email,{id:crypto.randomUUID(),email:body.email,user_metadata:body.data});
    assert(users.has(body.email));
    codes.set(body.email,'864213');
    return Response.json({});
  }
  if(path==='/auth/v1/verify'){
    const user=users.get(body.email);
    if(!user||body.token!==codes.get(body.email))return Response.json({code:'otp_expired'},{status:403});
    codes.delete(body.email);
    user.email_confirmed_at=new Date().toISOString();
    const token=crypto.randomUUID();
    sessions.set(token,user);
    return Response.json({user,access_token:token,refresh_token:token,expires_in:3600});
  }
  const token=options.headers.authorization?.replace('Bearer ','');
  if(path==='/auth/v1/user'){
    const user=sessions.get(token);
    return Response.json(user||{},{status:user?200:401});
  }
  if(path==='/auth/v1/logout'){sessions.delete(token);return new Response(null,{status:204});}
  throw Error('Unexpected Auth route '+path);
};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,env.APP_ORIGIN);
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      res.writeHead(asset?200:404,{'Content-Type':asset?.type||'text/plain'});res.end(asset?.body||'');return;
    }
    let raw='';for await(const chunk of req)raw+=chunk;
    if(req.method!=='GET')writes.push(url.pathname);
    const incoming=new Request(url,{method:req.method,headers:req.headers,body:raw||undefined});
    const result=await handleAccountAPI(incoming,env,{auth:new AccountAuth(env,provider),store});
    if(!result.ok)errors.push([url.pathname,result.status]);
    res.writeHead(result.status,{...Object.fromEntries(result.headers),'set-cookie':result.headers.getSetCookie()});
    res.end(await result.text());
  }catch(error){errors.push(error.message);res.writeHead(500);res.end();}
});
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-private',SIGNUP_MODE:'public'};
const btn=(where,name)=>where.getByRole('button',{name,exact:true});
const makePage=async(width,height)=>{
  const page=await browser.newPage({viewport:{width,height},isMobile:width<700,hasTouch:width<700,reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);
  await page.locator('#home-questionnaire').waitFor();
  return page;
};
const signUp=async(page,name)=>{
  const email=name.toLowerCase()+'@example.test';
  assert.equal(await page.locator('#home-explore').count(),0);
  await page.locator('#home-questionnaire').click();
  await page.locator('#chooser-preview summary').click();
  assert.match(await page.locator('#chooser-preview blockquote').innerText(),/Hourly workers/);
  await page.locator('#chooser-continue').click();
  assert.match(await page.locator('#account-feedback').innerText(),/After you verify your email/);
  await page.locator('#account-name').fill(name);
  await page.locator('#account-email').fill(email);
  await page.locator('#account-send').click();
  await page.locator('#account-code').waitFor();
  assert(codes.has(email));
  await page.locator('#account-code').fill(codes.get(email));
  await btn(page,'Verify code and continue').click();
  await page.locator('#questionnaire-rating-1').waitFor();
  return users.get(email);
};
const workspace=async user=>(await view(store,user)).workspace;
const firstMap=async user=>{
  const own=(await workspace(user)).maps.filter(map=>map.ownerId===user.id);
  assert.equal(own.length,1);
  return own[0];
};
const panel=page=>page.locator('.discussion-popover');
const openAlert=async(page,text)=>{
  await page.locator('#activity-open').click();
  await page.getByRole('button',{name:/Open activity/}).first().click();
  const pop=panel(page);
  await pop.getByText(text,{exact:true}).first().waitFor();
  await page.waitForFunction(()=>{
    const box=document.querySelector('.discussion-popover header')?.getBoundingClientRect();
    return box&&box.top>=0&&box.bottom<=innerHeight;
  });
};

try{
  const phone=await makePage(390,844),desktop=await makePage(1366,860);
  const lena=await signUp(phone,'Lena');
  const note='The weekly schedule can change on short notice.';
  await phone.locator('#questionnaire-rating-1').selectOption('2');
  await phone.locator('fieldset').filter({has:phone.locator('#questionnaire-rating-1')}).locator('summary').click();
  await phone.locator('#questionnaire-note-1').fill(note);
  await phone.locator('#questionnaire-save-draft').click();
  await btn(phone,'Resume questionnaire').first().waitFor();
  await phone.reload();
  await btn(phone,'Resume questionnaire').first().click();
  assert.equal(await phone.locator('#questionnaire-note-1').inputValue(),note);
  assert.equal(await phone.locator('#questionnaire-rating-1').inputValue(),'2');
  for(const [id,value] of [[2,5],[4,4],[5,2],[6,5],[9,2]]){
    await phone.locator('#questionnaire-rating-'+id).selectOption(String(value));
  }
  await phone.locator('#questionnaire-submit').click();
  await phone.locator('#questionnaire-view-map').waitFor();
  assert.match(await phone.locator('.questionnaire-next').innerText(),/Your map is private.*Map settings/);
  assert.match(await phone.locator('#questionnaire-skipped').innerText(),/24/);
  const original=await firstMap(lena);
  assert.equal(original.visibility,'private');
  const nodeFor=id=>original.nodes.find(node=>node.questionnaireItem===id);
  // Questions 1 and 2 intentionally share wording across different frames.
  assert.equal(nodeFor(1).title,nodeFor(2).title);
  assert.notEqual(nodeFor(1).parent,nodeFor(2).parent);
  await phone.locator('#questionnaire-view-map').click();
  await phone.locator('#editor-main [data-outline-node="'+nodeFor(1).id+'"]:focus').waitFor();
  await phone.locator('#discover-mode').click();
  await phone.locator('#home-explore').click();
  await phone.getByText('No other shared maps are available yet.',{exact:true}).waitFor();
  await btn(phone,'← Map Library').click();
  await btn(phone,'Open map').click();

  const ravi=await signUp(desktop,'Ravi');
  assert(!(await workspace(ravi)).maps.some(map=>map.id===original.id));
  await desktop.locator('#questionnaire-rating-1').selectOption('4');
  await desktop.locator('#questionnaire-submit').click();
  await desktop.locator('#questionnaire-view-map').click();
  assert.equal((await firstMap(ravi)).visibility,'private');
  await phone.locator('#map-questionnaire').click();
  await btn(phone,'Share map and questionnaire answers').click();
  await btn(phone,'Make map and answers private').waitFor();
  await phone.locator('#questionnaire-dismiss').click();
  await phone.locator('#discover-mode').click();
  assert.equal((await firstMap(lena)).visibility,'shared');

  // Explore from the Library, without a direct link or a seeded comparison.
  await desktop.locator('#discover-mode').click();
  const pending=Promise.withResolvers();
  await desktop.route('**/api/workspace',async route=>{
    await pending.promise;
    await route.continue();
  },{times:1});
  await desktop.locator('#home-explore').click();
  const search=desktop.locator('#library-search'),results=desktop.locator('#library-results');
  try{
    await search.fill('Lena');
    assert.match(await results.innerText(),/Checking shared maps/);
    await btn(results,'← Map Library').waitFor();
  }finally{pending.resolve();}
  await btn(results,'Compare with my map').waitFor();
  assert.equal(await search.inputValue(),'Lena');
  assert(await search.evaluate(el=>document.activeElement===el));
  await btn(results,'Compare with my map').click();
  await desktop.locator('#compare-map-a').selectOption({index:1});
  assert.match(await desktop.locator('#comparison-map-help').innerText(),/Only you can read/);
  await desktop.locator('#start-comparison').click();
  await desktop.waitForURL(/[#&]comparison=/);
  await desktop.locator('#presentation-outline').click();
  const selectClaim=()=>desktop.locator('#outline-comparison [data-node-id="'+nodeFor(1).id+'"]').getByRole('button',{name:/^Actions for /}).click();
  await selectClaim();
  const before=writes.length;
  const pop=panel(desktop);
  await btn(pop,'Ask a question').press('Enter');
  await btn(pop,'Request reason').waitFor();
  assert.equal(await desktop.locator('#reasoning-inquiry-mode').getAttribute('aria-pressed'),'true');
  assert.match(await pop.innerText(),/Disagree/);
  assert((await pop.innerText()).includes(note));
  await btn(pop,'Request reason').click();
  assert.equal(await btn(pop,'Send request').count(),0);
  await btn(pop,'Save for myself').waitFor();
  assert.equal(writes.length,before);
  assert.equal((await firstMap(ravi)).visibility,'private');
  await btn(pop,'Close').click();

  // A member chooses to share separately after reviewing the audience.
  await desktop.locator('#discover-mode').click();
  await btn(desktop,'Open map').click();
  await desktop.locator('#map-settings').click();
  await desktop.locator('#map-visibility').selectOption('shared');
  assert.match(await desktop.locator('#map-dialog').innerText(),/earlier messages/);
  await btn(desktop,'Share map').click();
  await desktop.locator('#comparison-mode').click();
  await btn(desktop,'Open comparison').click();
  await desktop.locator('#reasoning-compare-mode').click();
  await selectClaim();
  await btn(pop,'Ask a question').click();
  await btn(pop,'Request reason').click();
  assert.match(await pop.locator('.interaction-audience').innerText(),/Only you and Lena/);
  const question='What happens when people decline a new shift?';
  await desktop.locator('#interaction-comment').fill(question);
  await btn(pop,'Send request').click();
  await btn(pop,'Edit').waitFor();

  await openAlert(phone,question);
  assert.match(await panel(phone).locator('.interaction-context').innerText(),/Status Quo/);
  await btn(panel(phone),'Respond').click();
  await phone.locator('input[value=answer]').check();
  await btn(panel(phone),'Use an existing node').click();
  await phone.getByRole('button',{name:/Hourly.*Lena.*Goal State/}).click();
  const answer='Some people lose shifts. I want them to have a choice.';
  await phone.locator('#interaction-comment').fill(answer);
  await btn(panel(phone),'Send response').click();
  await btn(panel(phone),'Edit').waitFor();
  await desktop.reload();
  await openAlert(desktop,answer);
  assert((await pop.innerText()).includes(question));
  assert.match(await pop.locator('.interaction-context').innerText(),/Status Quo/);
  assert.match(await pop.locator('.interaction-reference-preview').innerText(),/Goal State/);
  const {discussions}=await workspace(ravi);
  assert.equal(discussions.length,2);
  const request=discussions.find(item=>item.body===question),response=discussions.find(item=>item.body===answer);
  assert.deepEqual(request.target,{type:'node',mapId:original.id,nodeId:nodeFor(1).id});
  assert.equal(response.target.entryId,request.id);
  assert.deepEqual(response.interaction.reference.target,{type:'node',mapId:original.id,nodeId:nodeFor(2).id});
  assert.deepEqual((await firstMap(lena)).nodes,original.nodes);
  // Even with a cached copy of Lena's map, a failed permission check
  // should return to the Library without offering the old results.
  await btn(pop,'Close').click();
  await desktop.locator('#discover-mode').click();
  await desktop.route('**/api/workspace',route=>route.abort(),{times:1});
  await desktop.locator('#home-explore').click();
  await desktop.locator('#home-explore').waitFor();
  assert.match(await desktop.locator('#workspace-message').innerText(),/Could not check access/);
  assert.equal(await btn(results,'Compare with my map').count(),0);

  // Sharing can change before the connection returns. Retry must use the
  // new audience and clear the outdated connection warning.
  await phone.locator('#discover-mode').click();
  await btn(phone,'Open map').click();
  await phone.locator('#map-questionnaire').click();
  await btn(phone,'Make map and answers private').click();
  await btn(phone,'Share map and questionnaire answers').waitFor();
  assert.equal((await firstMap(lena)).visibility,'private');
  await desktop.locator('#home-explore').click();
  await search.fill('Lena');
  await results.getByText(/No shared maps match/).waitFor();
  assert(await desktop.locator('#workspace-message').isHidden());
  assert.equal(await btn(results,'View map').count(),0);
  const after=await workspace(ravi);
  assert(!after.maps.some(m=>m.id===original.id&&!m.unavailable));
  assert.equal(after.discussions.length,0);
  assert.deepEqual(errors,[]);
  console.log('First visit passed from signup and private draft to sharing, a question and a reply citing a different node.');
}finally{
  await browser.close();
  await new Promise(done=>server.close(done));
}
