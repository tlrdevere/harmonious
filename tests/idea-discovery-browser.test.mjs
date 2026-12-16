import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {startQuestionnaire,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI,startAccountComparison} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,edit,addNode,view} from './accounts.test.mjs';

// Alice can browse Bob's shared branch and a submitted pilot answer. Her own
// map is private, and one former comparison source is no longer available.
const store=memoryStore(),pilot={id:crypto.randomUUID(),name:'Morgan'},former={id:crypto.randomUUID(),name:'Jay'};
for(const actor of [alice,bob,pilot,former])await seedActor(store,actor);
const owned=(workspace,actor)=>workspace.maps.find(map=>map.ownerId===actor.id);
await edit(store,alice,ws=>{addNode(ws,alice,'Personal lantern budget');});
await edit(store,former,ws=>{
  addNode(ws,former,'Withdrawn lantern proposal');owned(ws,former).visibility='shared';
});
const initial=(await view(store,alice)).workspace,formerId=owned(initial,former).id;
await startAccountComparison(store,alice.id,{aMapId:owned(initial,alice).id,bMapId:formerId});
await edit(store,former,ws=>{owned(ws,former).visibility='private';});

await edit(store,bob,ws=>{
  const map=owned(ws,bob);map.visibility='shared';map.name='Neighbourhood walks';
  const parent=addNode(ws,bob,'Some crossings are hard to see');
  const child=addNode(ws,bob,'Lantern batteries run down before dawn');
  Object.assign(child,{parent:parent.id,summary:'Curb edges are hard to spot.',details:'Maintenance log number seventeen.'});
  addNode(ws,bob,'Replace lantern batteries every month').parent='action';
  addNode(ws,bob,'A working lantern at every crossing').parent='goal';
  for(let i=1;i<=21;i++)addNode(ws,bob,'Footpath observation '+i);
  synchronizeIdeas(ws,map);
});
await edit(store,pilot,ws=>{
  const map=owned(ws,pilot);map.name='Local services';
  submitQuestionnaire(startQuestionnaire(map),{4:{rating:2,note:'Consider smaller routes.'}});
  synchronizeIdeas(ws,map);
});
await edit(store,pilot,ws=>{owned(ws,pilot).visibility='shared';});
const workspace=(await view(store,alice)).workspace,shared=owned(workspace,bob),survey=owned(workspace,pilot);
assert(workspace.maps.find(map=>map.id===formerId)?.unavailable);
const child=shared.nodes.find(n=>n.summary.startsWith('Curb edges')),parent=shared.nodes.find(n=>n.id===child.parent);
const answer=survey.nodes.find(n=>n.questionnaireItem===4);
const before=await store.snapshot(),errors=[],assets=await clientAssets();
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
let signedIn=alice;
const auth={env,identify:async()=>({actor:signedIn,cookies:[]})};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,env.APP_ORIGIN);
    if(url.pathname.startsWith('/api/')){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const request=new Request(url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
      const response=await handleAccountAPI(request,env,{store,auth});
      if(!response.ok)errors.push([url.pathname,response.status]);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());return;
    }
    const asset=assets[url.pathname];
    res.writeHead(asset?200:404,{'content-type':asset?.type||'text/plain'});res.end(asset?.body||'Not found');
  }catch(error){errors.push(error.message);res.writeHead(500);res.end('Test server error');}
});
const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT||resolve('node_modules/playwright/index.mjs')));
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
env.APP_ORIGIN='http://127.0.0.1:'+server.address().port;
const route=page=>new URLSearchParams(new URL(page.url()).hash.slice(1));
const privateQuery=async page=>{
  assert(!decodeURIComponent(page.url()).includes('curb'),'The search stays out of the address');
  assert(!await page.evaluate(()=>JSON.stringify(history.state).includes('curb')),'Browser history omits the search text');
};
const fit=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The page fits the viewport');
const active=async(page,view)=>page.locator('#discovery-'+view+'[aria-pressed=true]').waitFor();
const card=(page,map,node)=>page.locator(`#library-results .idea-card[data-map="${map.id}"][data-node="${node.id}"]`);
const openButton=result=>result.getByRole('button',{name:'Open idea',exact:true});
try{
  for(const layout of ['canvas','outline']){
    const phone=layout==='outline';
    const page=await browser.newPage({viewport:phone?{width:320,height:640}:{width:1440,height:960},reducedMotion:'reduce'});
    page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
    if(phone)await page.clock.install();
    await page.goto(env.APP_ORIGIN+'/#library=comparisons&browse=ideas&layout='+layout);
    await active(page,'ideas');await fit(page);
    const results=page.locator('#library-results'),cards=results.locator('.idea-card');
    const search=page.locator('#library-search'),frame=page.locator('select#idea-frame');
    assert.equal(await frame.inputValue(),'all');assert.equal(await cards.count(),20);
    await page.locator('#idea-more').press('Enter');
    assert(await openButton(cards.nth(20)).evaluate(button=>document.activeElement===button),'Paging focuses the first new result');
    const ids=await cards.evaluateAll(elements=>elements.map(el=>el.dataset.node));
    const expected=[...shared.nodes,...survey.nodes].filter(n=>n.parent!==null).map(n=>n.id);
    assert.deepEqual(ids.sort(),expected.sort(),'Each shared content node appears once, including the second page');
    assert.doesNotMatch(await results.innerText(),/Personal lantern budget|Withdrawn lantern proposal|Unavailable source map/);
    await search.fill('city buses');
    const rated=card(page,survey,answer);
    assert((await rated.innerText()).includes(answer.title));assert.match(await rated.innerText(),/Disagree/);
    await search.fill('maintenance log');assert.equal(await cards.count(),0,'Hidden reasoning is not a search field');
    await search.fill(bob.name);assert.equal(await cards.count(),0,'Author names do not identify results through search');
    await search.fill('LANTERN');assert.equal(await cards.count(),3);
    for(const [value,label] of [['goal','Goal State'],['action','Transformative Action'],['status','Status Quo']]){
      await frame.selectOption(value);assert.equal(await cards.count(),1);
      assert((await cards.innerText()).includes(label));
    }
    await search.fill('curb edges');
    const result=card(page,shared,child),details=result.locator('details.idea-source'),open=openButton(result);
    const visible=await result.innerText();
    for(const text of [child.title,child.summary,parent.title])assert(visible.includes(text),text);
    for(const text of [bob.name,shared.name]){
      assert(!visible.includes(text));assert(!(await result.ariaSnapshot()).includes(text),'Source starts hidden for screen readers');
    }
    await details.locator('summary').press('Enter');
    await details.getByText(shared.name,{exact:true}).waitFor();
    for(const text of [bob.name,shared.name])assert((await details.innerText()).includes(text));
    if(phone){
      const previous=await details.elementHandle();
      await page.clock.fastForward(31000);
      await page.waitForFunction(old=>!old.isConnected,previous);
      await details.getByText(shared.name,{exact:true}).waitFor();
      assert(await details.locator('summary').evaluate(el=>document.activeElement===el),'Polling keeps the source control focused');
    }
    await fit(page);await privateQuery(page);

    const checkSource=async presentation=>{
      const panel=presentation==='outline'?'#outline-source':'#reference-canvas';
      await page.locator(panel+` .selected[data-node-id="${child.id}"]`).waitFor();
      assert.equal(await page.locator('#reference-detail h2').innerText(),child.title);
      assert.equal(route(page).get('source'),shared.id);assert.equal(route(page).get('node'),child.id);
      assert.equal(route(page).get('layout'),presentation);await privateQuery(page);
      await page.locator('#back-to-ideas').waitFor();await fit(page);
    };
    const checkReturn=async()=>{
      await active(page,'ideas');await open.waitFor();
      assert.equal(await search.inputValue(),'curb edges');assert.equal(await frame.inputValue(),'status');
      assert.equal(await cards.count(),1);await privateQuery(page);
      await details.getByText(shared.name,{exact:true}).waitFor();
      await page.waitForFunction(()=>document.activeElement.closest('.idea-card')!==null);
      assert(await open.evaluate(button=>document.activeElement===button),'Returning restores keyboard focus to the selected result');
      await fit(page);
    };
    await open.press('Enter');await checkSource(layout);
    if(!phone){
      // Switching layout keeps the same node and takes no extra Back step.
      await page.locator('#presentation-outline').click();await checkSource('outline');
    }
    if(phone)await page.locator('#back-to-ideas').press('Enter');
    else await page.goBack();
    await checkReturn();
    await page.goForward();await checkSource('outline');
    await page.goBack();await checkReturn();

    if(!phone){
      // A failed refresh must not open the source or leave a source URL
      // above the results. Back can be retried once the connection returns.
      const endpoint=env.APP_ORIGIN+'/api/workspace';
      const failure=page.locator('#workspace-message').filter({hasText:'Unable to check access'});
      await page.route(endpoint,route=>route.abort());
      await page.goForward();await failure.waitFor();
      assert.equal(route(page).get('browse'),'ideas');await active(page,'ideas');
      await page.unroute(endpoint);
      await open.click();await checkSource(layout);await failure.waitFor({state:'hidden'});
      await page.route(endpoint,route=>route.abort());
      await page.goBack();await failure.waitFor();await checkSource(layout);
      await page.unroute(endpoint);
      await page.locator('#back-to-ideas').click();await checkReturn();
      await failure.waitFor({state:'hidden'});
    }

    await page.locator('#discovery-list').press('Enter');await active(page,'list');
    assert.equal(await cards.count(),0);await fit(page);
    await page.locator('#discovery-compass').press('Enter');await active(page,'compass');await fit(page);
    await page.goForward();await checkSource(layout);
    await page.locator('#back-to-ideas').click();await checkReturn();
    if(!phone){
      await open.click();await checkSource(layout);
      await page.reload();await checkSource(layout);
      await page.locator('#back-to-ideas').click();await active(page,'ideas');
      assert.equal(await search.inputValue(),'','Reload forgets the previous search');
      assert.equal(await frame.inputValue(),'all');assert.equal(await details.getAttribute('open'),null);
    }
    await page.locator('#discovery-compass').press('Enter');await active(page,'compass');
    await page.locator('#discovery-ideas').press('Enter');await active(page,'ideas');
    assert.deepEqual(await store.snapshot(),before,'Browsing does not change account records');
    if(phone){
      // The same tab can be used by a different participant. Clear the old
      // search and disclosures before displaying the new workspace.
      await search.fill('curb edges');await details.locator('summary').click();
      await details.getByText(shared.name,{exact:true}).waitFor();
      for(const actor of [former,alice]){
        signedIn=actor;
        const old=await details.elementHandle();
        await page.clock.fastForward(31000);
        await page.waitForFunction(el=>!el.isConnected,old);
        await active(page,'ideas');await details.waitFor();
        assert.equal(await search.inputValue(),'');assert.equal(await details.getAttribute('open'),null);
      }
      // A card in an already open tab is not evidence of continuing access.
      await search.fill('curb edges');await open.waitFor();
      await edit(store,bob,ws=>{owned(ws,bob).visibility='private';});
      await open.click();
      await page.locator('#workspace-message').filter({hasText:/unavailable/i}).waitFor();
      await active(page,'ideas');assert.equal(await result.count(),0);
      assert.equal(await page.locator('#discover-workspace').isVisible(),false);
      await page.reload();await active(page,'ideas');
      await search.fill('lantern');assert.equal(await cards.count(),0);

      // A source already being read must also disappear when the next
      // account poll reports that its owner has stopped sharing.
      await search.fill('city buses');await openButton(rated).click();
      await page.locator(`#outline-source .selected[data-node-id="${answer.id}"]`).waitFor();
      assert.equal(route(page).get('source'),survey.id);
      await edit(store,pilot,ws=>{owned(ws,pilot).visibility='private';});
      const poll=page.waitForResponse(env.APP_ORIGIN+'/api/workspace');
      await page.clock.fastForward(31000);assert((await poll).ok());
      await active(page,'ideas');
      await page.locator('#workspace-message').filter({hasText:/unavailable/i}).waitFor();
      assert.equal(route(page).get('browse'),'ideas');assert.equal(route(page).has('source'),false);
      assert.equal(await search.inputValue(),'city buses');assert.equal(await cards.count(),0);
      assert.equal(await page.locator('#discover-workspace').isVisible(),false);
      assert(!(await page.locator('body').innerText()).includes(answer.title));
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Idea discovery browser passed shared-node paging, search, filters, source reveal, ratings, navigation, mobile layout and retraction.');
}finally{await browser.close();await new Promise(done=>server.close(done));}
