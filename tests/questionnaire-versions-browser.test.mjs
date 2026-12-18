import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,view} from './accounts.test.mjs';

// The real account UI and Worker run locally. Only sign-in and persistence
// are simulated. Each browser context has its own fictional session.
const store=memoryStore(),assets=await clientAssets(),errors=[],writes=[];
for(const actor of [alice,bob])await seedActor(store,actor);
const auth={
  requestCode:async()=>({message:'Check the test inbox.'}),
  async verifyCode({email,code}){
    assert.equal(email,'alice@example.test');
    assert.equal(code,'123456');
    return {cookies:['fixture=alice; HttpOnly; Path=/']};
  },
  async identify(request){
    const user=request.headers.get('cookie')?.match(/fixture=(alice|bob)/)?.[1];
    return {actor:user==='alice'?alice:user==='bob'?bob:null,cookies:[]};
  }
};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,env.APP_ORIGIN);
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      res.writeHead(asset?200:404,{'content-type':asset?.type||'text/plain'});
      return res.end(asset?.body||'');
    }
    let raw='';for await(const chunk of req)raw+=chunk;
    if(req.method!=='GET')writes.push(url.pathname);
    const request=new Request(url,{method:req.method,headers:req.headers,body:raw||undefined});
    const result=await handleAccountAPI(request,env,{store,auth});
    if(!result.ok)errors.push([url.pathname,result.status]);
    res.writeHead(result.status,{...Object.fromEntries(result.headers),'set-cookie':result.headers.getSetCookie()});
    res.end(await result.text());
  }catch(e){errors.push(e.message);res.writeHead(500);res.end();}
});
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-private',SIGNUP_MODE:'public'};
const local='local-participation-v1',pilot='us-pilot-v1',privateText='privateFitTest841';
const find=async(actor,version)=>(await view(store,actor)).workspace.maps.find(m=>m.questionnaire?.version===version);
const answers=map=>[...map.nodes,...map.philosophyNodes].filter(n=>n.questionnaireItem);
async function session(width,user){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700,reducedMotion:'reduce'});
  if(user)await page.context().addCookies([{name:'fixture',value:user,url:origin}]);
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',request=>{
    if([request.url(),request.postData(),JSON.stringify(request.headers())].some(v=>v?.includes(privateText)))errors.push('Reflection leaked to a request');
  });
  return page;
}
const click=(page,id)=>page.locator('#'+id).click();
const fit=async page=>assert(await page.locator('#questionnaire-dialog').evaluate(el=>
  [el,el.querySelector('.questionnaire-content')].every(box=>box.scrollWidth<=box.clientWidth+1)),'The questionnaire must fit the phone.');
async function enter(page,version){
  await page.context().clearCookies();
  if(page.url().startsWith(origin))await page.goto('about:blank');
  await page.goto(origin+'/index.html');
  await click(page,'home-questionnaire');
  const chooser=page.locator('#questionnaire-chooser');
  assert.equal(await page.locator('#home-explore').count(),0);
  assert(await chooser.locator('#chooser-scratch summary').isVisible());
  assert(await chooser.locator('#chooser-continue').isVisible());
  const switcher=chooser.getByRole('combobox',{name:'Choose another questionnaire'});
  await switcher.selectOption(local);
  if(version===local){
    assert.equal(await chooser.locator('#chooser-continue').count(),0);
    assert.match(await chooser.locator('.chooser-description').innerText(),/without a Compass score/);
    await chooser.locator('#chooser-local-preview summary').press('Enter');
    assert.match(await chooser.innerText(),/local decisions/i);
    assert(await chooser.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }else{
    await switcher.selectOption(pilot);
    assert.equal(await chooser.locator('#chooser-local').count(),0);
    assert.match(await chooser.locator('.chooser-description').innerText(),/political compass/);
  }
  await click(page,version===local?'chooser-local':'chooser-continue');
  await click(page,'account-intent-signin');
  await page.locator('#account-email').fill('alice@example.test');
  await click(page,'account-send');
  await page.locator('#account-code').fill('123456');
  await click(page,'account-verify');
  await page.locator('#questionnaire-heading').filter({hasText:version===local?'Local participation':'Worldview questionnaire'}).waitFor();
}
async function rate(page,entries){
  for(const [id,value] of Object.entries(entries))
    await page.locator('#questionnaire-rating-'+id).selectOption(String(value));
}
async function saveDraft(page){
  await click(page,'questionnaire-save-draft');
  await page.locator('#questionnaire-dialog').waitFor({state:'hidden'});
}
async function submit(page){
  await click(page,'questionnaire-submit');
  await page.locator('#questionnaire-heading').filter({hasText:'Questionnaire results'}).waitFor();
}
async function share(page,enabled=true){
  await click(page,'questionnaire-share');
  await page.locator('#questionnaire-share').filter({hasText:enabled?/Make map and answers private/:/Share map and questionnaire answers/}).waitFor();
}
async function compass(page){
  if(page.url().startsWith(origin))await page.goto('about:blank');
  await page.goto(origin+'/#library=comparisons&browse=compass');
  await page.getByRole('heading',{name:'Plotted maps',exact:true}).waitFor();
}

try{
  const phone=await session(390),desk=await session(1366,'alice'),reader=await session(1280,'bob');
  // Start on the existing empty private map, then give the same participant
  // two private drafts. The same question number has different meanings.
  await enter(phone,local);
  await fit(phone);
  assert.equal(await phone.locator('#questionnaire-dialog fieldset').count(),4);
  await rate(phone,{1:5,4:2});
  await phone.locator('fieldset').filter({has:phone.locator('#questionnaire-rating-1')}).locator('summary').click();
  const note='The council publishes notices on Fridays.';
  await phone.locator('#questionnaire-note-1').fill(note);
  await saveDraft(phone);
  const first=await find(alice,local);
  assert.equal(first.visibility,'private');
  assert.equal(first.questionnaire.status,'draft');
  await desk.goto(origin+'/#library=maps&layout=canvas');
  await desk.locator('#library-create').getByRole('button',{name:'Create map',exact:true}).click();
  await desk.locator('#map-name-input').fill('Pilot only');
  await desk.locator('#map-start-input').selectOption(local);
  const preview=await desk.locator('#map-start-group .field-help').innerText();
  assert.match(preview,/4 statements/);
  assert.match(preview,/private map/);
  assert.match(preview,/no Compass score/);
  await desk.locator('#map-start-input').selectOption('questionnaire');
  await click(desk,'confirm-map');
  await rate(desk,{4:5,5:2,6:4});
  await saveDraft(desk);
  const second=await find(alice,pilot);
  assert.notEqual(first.id,second.id);
  assert.equal(await find(bob,local),undefined);
  assert.equal(await find(bob,pilot),undefined);
  await Promise.all([enter(phone,local),enter(desk,pilot)]);
  assert.equal(await phone.locator('#questionnaire-note-1').inputValue(),note);
  assert.equal(await phone.locator('#questionnaire-rating-4').inputValue(),'2');
  assert.equal(await desk.locator('#questionnaire-rating-4').inputValue(),'5');
  assert.equal(await desk.locator('#questionnaire-note-1').inputValue(),'');

  // Lose the response after a successful commit and retry from the form.
  const loseReply=async route=>{
    if(route.request().method()!=='PUT')return route.continue();
    assert((await route.fetch()).ok());await route.abort('internetdisconnected');
  };
  await phone.route('**/api/workspace',loseReply);
  await click(phone,'questionnaire-submit');
  await phone.locator('.questionnaire-error').filter({hasText:/try again/i}).waitFor();
  await phone.unroute('**/api/workspace',loseReply);
  const committed=await find(alice,local);
  assert.equal(committed.id,first.id);
  assert.equal(committed.questionnaire.status,'submitted');
  assert.equal(answers(committed).length,2);
  await submit(phone);
  assert.deepEqual(await find(alice,local),committed);
  assert.equal(await phone.locator('#questionnaire-dialog .compass-point,#compass-reflection').count(),0);
  await click(phone,'questionnaire-view-map');
  await phone.locator('#editor-main [data-outline-node]:focus').filter({hasText:'local decisions'}).waitFor();
  await click(phone,'map-questionnaire');
  await click(phone,'questionnaire-skipped');
  assert.equal(await phone.locator('#questionnaire-rating-1,#questionnaire-rating-4').count(),0);
  await rate(phone,{2:3,3:4});
  await click(phone,'questionnaire-add-answers');
  await phone.locator('#questionnaire-change-4').press('Enter');
  await rate(phone,{4:5});
  await phone.locator('#questionnaire-edit-save').press('Enter');
  await phone.locator('#questionnaire-change-4:focus').waitFor();
  await fit(phone);
  assert.equal(await phone.locator('#questionnaire-skipped,#compass-reflection,.questionnaire-dialog .compass-point').count(),0);
  const complete=answers(await find(alice,local));
  assert.deepEqual(complete.map(n=>[n.questionnaireItem,n.parent,n.questionnaireRating]),[[1,'status',5],[2,'action',3],[3,'goal',4],[4,'philosophy',5]]);
  for(const n of answers(committed))assert.equal(complete.find(m=>m.questionnaireItem===n.questionnaireItem).id,n.id);
  assert.deepEqual(await find(alice,pilot),second);
  assert.equal(await find(bob,local),undefined);
  await share(phone);
  assert.equal((await find(bob,local)).id,first.id);
  assert.equal(await find(bob,pilot),undefined);
  await compass(reader);
  assert.equal(await reader.locator('.compass-point,.compass-map-choice').count(),0);
  await click(reader,'discovery-list');
  await reader.locator('#library-results').getByText(first.name,{exact:true}).waitFor();
  await reader.locator('#library-results').getByRole('button',{name:'View map',exact:true}).click();
  await click(reader,'source-questionnaire');
  await reader.locator('#questionnaire-dialog').getByText(note,{exact:true}).waitFor();
  assert.equal(await reader.locator('#questionnaire-share,#compass-reflection,.questionnaire-dialog .compass-point').count(),0);

  // A missing rating prevents placement. Each rated contribution explains
  // its sign and its actual share of the axis total.
  await submit(desk);
  const explanation=desk.locator('#questionnaire-dialog .compass-explanation');
  await explanation.locator(':scope > summary').click();
  assert.equal(await explanation.getAttribute('data-coverage'),'insufficient');
  assert.equal(await desk.locator('#compass-reflection').count(),0);
  await click(desk,'questionnaire-skipped');await rate(desk,{9:3});
  await click(desk,'questionnaire-add-answers');
  await desk.getByText('Economic -5 (2/3) · Social -5 (2/3)',{exact:true}).waitFor();
  await explanation.locator(':scope > summary').press('Enter');
  assert.equal(await explanation.getAttribute('data-coverage'),'partial');
  assert.match(await explanation.locator('[data-contribution="4"]').innerText(),/[-−]5/);
  assert.match(await explanation.locator('[data-contribution="5"]').innerText(),/[-−]2\.5/);
  const reflect=async()=>{
    const writesBefore=writes.length;
    await desk.locator('#compass-reflection > summary').press('Enter');
    assert.equal(await desk.locator('#compass-accurate').inputValue(),'');
    assert.equal(await desk.locator('#compass-missing').inputValue(),'');
    await desk.locator('#compass-fit').selectOption('mostly');
    await desk.locator('#compass-accurate').fill(privateText+'Accurate');
    await desk.locator('#compass-missing').fill(privateText+'Missing');
    await desk.locator('#compass-reconsider').selectOption('yes');
    assert.equal(writes.length,writesBefore);
    assert(!await desk.evaluate(text=>JSON.stringify([sessionStorage,localStorage,history.state,document.cookie]).includes(text),privateText));
  };
  await reflect();await click(desk,'compass-clear');
  await reflect();
  await click(desk,'questionnaire-skipped');await rate(desk,{10:3,11:3});
  await click(desk,'questionnaire-add-answers');
  await desk.locator('.compass-explanation[data-coverage=complete]').waitFor();
  await reflect();await share(desk);
  assert.equal((await find(bob,pilot)).id,second.id);
  assert(!JSON.stringify(await store.snapshot()).includes(privateText));
  await click(desk,'questionnaire-dismiss');
  await click(desk,'map-questionnaire');
  await reflect();
  await click(desk,'questionnaire-dismiss');
  await desk.locator('.account-controls>summary').click();
  const pending=desk.waitForEvent('download');
  await click(desk,'download-workspace');
  const file=await pending,exported=await readFile(await file.path(),'utf8');await file.delete();
  assert(!exported.includes(privateText));
  assert(JSON.parse(exported).maps.some(m=>m.id===second.id));

  await compass(reader);
  assert.equal(await reader.locator('.compass-map-choice').count(),1);
  await reader.locator('.compass-map-choice').filter({hasText:'Pilot only'}).click();
  await reader.locator('.compass-detail .compass-explanation[data-coverage=complete] > summary').click();
  assert.equal(await reader.locator('#compass-reflection').count(),0);
  assert(!(await reader.locator('#library-results').innerText()).includes(privateText));
  await share(phone,false);
  assert.equal(await find(bob,local),undefined);
  assert.equal((await find(bob,pilot)).id,second.id);
  await reader.reload();await click(reader,'discovery-list');
  await reader.locator('#library-results').getByText('Pilot only',{exact:true}).waitFor();
  assert.equal(await reader.locator('#library-results').getByText(first.name,{exact:true}).count(),0);

  // A direct start on a blank desktop map may switch versions only before
  // saving. Declining keeps the original rating. Confirming discards it.
  const blank=(await view(store,bob)).workspace.maps.find(m=>m.ownerId===bob.id);
  await reader.goto(origin+'/index.html#map='+blank.id+'&layout=canvas');
  await click(reader,'map-questionnaire');
  const picker=reader.locator('#questionnaire-version');
  assert.equal(await picker.inputValue(),pilot);
  await rate(reader,{4:1});
  reader.once('dialog',dialog=>dialog.dismiss());
  await picker.selectOption(local);
  assert.equal(await picker.inputValue(),pilot);
  assert.equal(await reader.locator('#questionnaire-rating-4').inputValue(),'1');
  reader.once('dialog',dialog=>dialog.accept());
  await picker.selectOption(local);
  assert.equal(await picker.inputValue(),local);
  assert.equal(await reader.locator('#questionnaire-rating-4').inputValue(),'');
  await rate(reader,{2:5});
  await submit(reader);
  const own=await find(bob,local);
  assert.equal(own.id,blank.id);
  assert.equal(own.visibility,'private');
  assert.deepEqual(answers(own).map(n=>n.questionnaireItem),[2]);
  await click(reader,'questionnaire-skipped');
  assert.equal(await picker.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Personal questionnaire choice, mixed drafts, lost reply, mobile Outline, skipped answers, score explanations, private reflection, List, Compass and withdrawal passed.');
}catch(error){
  for(const context of browser.contexts())for(const page of context.pages()){
    console.error(page.url(),(await page.locator('body').innerText()).slice(0,400));
  }
  console.error(errors);throw error;
}finally{
  await browser.close();await new Promise(done=>server.close(done));
}
