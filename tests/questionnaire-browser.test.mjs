import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {PILOT_ITEMS} from '../dist/questionnaire-model.mjs';
import {alice,bob,memoryStore,seedActor,view} from './accounts.test.mjs';

const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT||resolve('node_modules/playwright/index.mjs')).href);
const store=memoryStore(),errors=[],failures=[];
const starterSave=Promise.withResolvers();
for(const actor of [alice,bob])await seedActor(store,actor);
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const auth={env,identify:async request=>({actor:request.headers.get('cookie')?.includes('test-actor=bob')?bob:alice,cookies:[]})};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,env.APP_ORIGIN||'http://localhost');
    if(url.pathname.startsWith('/api/')){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const incoming=new Request(url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
      // Delay the starter map until Alice asks to save her questionnaire draft.
      if(url.pathname==='/api/workspace'&&req.method==='PUT')await starterSave.promise;
      const response=await handleAccountAPI(incoming,env,{store,auth}),text=await response.text();
      if(response.status>=400)failures.push([url.pathname,response.status,text.slice(0,220)]);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(text);return;
    }
    const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    if(!/^[a-z0-9.-]+$/.test(name)){res.writeHead(404);res.end();return;}
    let content=await readFile(resolve('dist',name));
    if(name==='index.html')content=content.toString().replace('src="./app.mjs"','src="./beta-boot.mjs"').replace('</head>','<link rel="stylesheet" href="./accounts.css"></head>');
    res.setHeader('content-type',name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':name.endsWith('.mjs')?'text/javascript':'application/octet-stream');
    res.end(content);
  }catch(error){res.writeHead(500);res.end(error.message);}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
env.APP_ORIGIN=origin;
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
const pages=[];
async function session(actor){
  const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  await context.addCookies([{name:'test-actor',value:actor,url:origin}]);
  const page=await context.newPage();pages.push(page);page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  return page;
}
async function visit(page,hash){
  if(page.url().startsWith(origin)){
    await page.evaluate(value=>history.replaceState(null,'','/#'+value),hash);
    await page.reload();
  }else await page.goto(origin+'/#'+hash);
}
async function createPilot(page,name,layout='canvas'){
  await visit(page,'library=maps&layout='+layout);
  await page.locator('#library-create').getByRole('button',{name:'Create map',exact:true}).click();
  await page.locator('#map-name-input').fill(name);
  await page.locator('#map-start-input').selectOption('questionnaire');
  const help=await page.locator('#map-start-group .field-help').innerText();
  assert.match(help,/skip any or save a draft/i);
  assert.match(help,/private map.*whether to share/i);
  await page.getByRole('button',{name:'Continue to questionnaire'}).click();
  await page.getByRole('heading',{name:'Worldview questionnaire',exact:true}).waitFor();
}
async function progress(page,core,optional){
  const total=PILOT_ITEMS.filter(item=>item.core).length;
  const status=page.locator('#questionnaire-progress[role=status]');
  assert.equal(await status.innerText(),`Answered ${core}/${total} core · ${optional}/${PILOT_ITEMS.length-total} optional`);
}
async function fillRatings(page,entries){
  for(const [id,rating] of Object.entries(entries))await page.locator('#questionnaire-rating-'+id).selectOption(String(rating));
}
async function submit(page){
  await page.locator('#questionnaire-submit').click();
  await page.getByRole('heading',{name:'Questionnaire results',exact:true}).waitFor();
}
async function share(page){
  const share=page.getByRole('button',{name:'Share map and questionnaire answers',exact:true}),details=page.locator('#questionnaire-share-details');
  assert.equal(await share.getAttribute('aria-describedby'),'questionnaire-share-details');
  const explanation=await details.innerText();
  assert.match(explanation,/Anyone can join the beta.*If you share, current and future beta members.*ratings, notes.*Compass point/);
  assert.match(explanation,/Copies can keep your ratings and notes even after you make the map private/);
  assert.match(explanation,/both maps are shared, only you and the other owner can read earlier messages/);
  await share.click();
  await page.getByRole('button',{name:'Make map and answers private',exact:true}).waitFor();
  assert.match(await details.innerText(),/Current and future beta members.*ratings, notes.*Compass point/);
  assert.match(await details.innerText(),/Making the map private.*Copies can keep your ratings and notes/);
}
async function compass(page){
  await visit(page,'library=comparisons&browse=compass');
  await page.getByRole('heading',{name:'Plotted maps',exact:true}).waitFor();
}
try{
  const a=await session('alice'),b=await session('bob'),name='Alice survey map',note='Night shifts are different in my town.';
  await createPilot(a,name);
  await progress(a,0,0);
  // There are 30 statements. Reach the save controls without tabbing
  // through every item, then return to the first field on an empty submit.
  const active=page=>page.evaluate(()=>document.activeElement?.id);
  assert.equal(await active(a),'questionnaire-heading');
  await a.keyboard.press('Tab');assert.equal(await active(a),'questionnaire-dismiss');
  await a.keyboard.press('Tab');assert.equal(await active(a),'questionnaire-jump');
  await a.keyboard.press('Enter');assert.equal(await active(a),'questionnaire-save-draft');
  await a.keyboard.press('Tab');assert.equal(await active(a),'questionnaire-submit');
  await a.keyboard.press('Enter');assert.equal(await active(a),'questionnaire-rating-1');
  assert.match(await a.locator('.questionnaire-error').innerText(),/at least one rating or note/);
  // The first two statements have identical wording but different frames.
  for(const [id,frame] of [[1,'Status Quo'],[2,'Goal State']]){
    const rating=a.getByRole('combobox',{name:'Your rating for question '+id+' · '+frame});
    assert.equal(await rating.getAttribute('id'),'questionnaire-rating-'+id);
    assert.equal(await rating.getAttribute('aria-describedby'),'questionnaire-statement-'+id+' questionnaire-prompt-'+id);
  }
  await fillRatings(a,{1:3,4:5,9:3,5:3,6:3});
  await progress(a,5,0);
  assert.equal(await a.locator('.questionnaire-error').innerText(),'');
  const item=a.locator('fieldset').filter({has:a.locator('#questionnaire-rating-1')});
  await item.locator('summary').click();await item.locator('textarea').fill(note);
  await progress(a,5,0);
  const unrated=a.locator('fieldset').filter({has:a.locator('#questionnaire-rating-12')});
  await unrated.locator('summary').click();await unrated.locator('textarea').fill('   ');
  await progress(a,5,0);
  await unrated.locator('textarea').fill('I would need a local example.');
  await progress(a,6,0);
  await a.locator('.questionnaire-extra > summary').click();
  await fillRatings(a,{13:5});await progress(a,6,1);
  await fillRatings(a,{13:''});await progress(a,6,0);
  await a.locator('#storage-status').filter({hasText:'Saving…'}).waitFor({state:'attached'});
  await a.locator('#questionnaire-save-draft').click();
  assert.equal(await a.locator('#questionnaire-dialog').getAttribute('aria-busy'),'true');
  starterSave.resolve();
  await a.locator('#questionnaire-dialog').waitFor({state:'hidden'});
  assert.equal(await active(a),'map-questionnaire');
  const find=async(owner,title)=>(await view(store,owner)).workspace.maps.find(map=>map.name===title);
  const draft=await find(alice,name);assert.equal(draft.questionnaire.status,'draft');
  assert.equal(await find(bob,name),undefined);
  await a.reload();await a.getByRole('button',{name:'Resume questionnaire',exact:true}).first().click();
  assert.equal(await a.locator('#questionnaire-rating-1').inputValue(),'3');
  assert.equal(await a.locator('#questionnaire-note-1').inputValue(),note);
  await progress(a,6,0);
  await submit(a);
  assert.equal(await a.locator('#questionnaire-skipped').innerText(),'Answer skipped questions (24)');
  assert.match(await a.locator('.questionnaire-next').innerText(),/Your map is private/);
  assert(await a.locator('#questionnaire-view-map').isVisible());
  assert(await a.locator('#questionnaire-view-philosophy').isVisible());
  assert.match(await a.locator('#questionnaire-dialog').innerText(),/Economic -5 \(2\/3\) · Social 0 \(2\/3\)/);
  const ready=await find(alice,name);
  assert.equal(ready.visibility,'private');
  assert.equal(await find(bob,name),undefined);
  const nodes=[...ready.nodes,...ready.philosophyNodes];
  assert.deepEqual(nodes.filter(n=>n.parent===null).map(n=>[n.id,n.summary,n.details]),['status','action','goal','philosophy'].map(id=>[id,'','']));
  for(const node of nodes.filter(n=>n.parent!==null))assert.equal(node.parent,PILOT_ITEMS.find(item=>item.id===node.questionnaireItem).frame);
  assert.equal(nodes.filter(n=>n.parent!==null).length,6);
  assert.equal(nodes.find(n=>n.questionnaireItem===1).questionnaireRating,3);
  assert.equal(nodes.find(n=>n.questionnaireItem===12).summary,'No rating');
  await b.clock.install();
  await compass(b);assert.equal(await b.locator('.compass-point').count(),0);
  const card=a.locator('.questionnaire-answer').filter({hasText:PILOT_ITEMS[3].statement});
  await card.getByRole('button',{name:'Change my answer'}).click();
  await fillRatings(a,{4:3});await a.locator('#questionnaire-edit-save').click();
  await a.getByText('Economic 0 (2/3) · Social 0 (2/3)',{exact:true}).waitFor();
  assert.equal(await active(a),'questionnaire-change-4');
  assert.equal(await card.getByRole('button',{name:'Change my answer for question 4 · Transformative Action'}).count(),1);
  await share(a);assert.equal((await find(bob,name))?.visibility,'shared','Bob receives the published map from the account projection');await compass(b);
  await b.locator('#library-search').fill('AliCe');
  await b.getByRole('button',{name:/Alice survey map .*at economic 0.0, social 0.0/}).click();
  await b.locator('.compass-answers summary').click();await b.getByText(note,{exact:true}).waitFor();
  await b.getByText('I would need a local example.',{exact:true}).waitFor();
  await b.getByRole('button',{name:'Open worldview map'}).click();
  await b.locator('#reference-title').filter({hasText:name}).waitFor();
  await b.locator('#source-questionnaire').click();
  await b.getByRole('heading',{name:'Questionnaire results'}).waitFor();
  assert.equal(await b.locator('.questionnaire-next,#questionnaire-share,#questionnaire-skipped').count(),0);
  await b.keyboard.press('Tab');await b.keyboard.press('Tab');
  assert.equal(await active(b),'questionnaire-reading');
  await b.keyboard.press('PageDown');
  await b.waitForFunction(()=>document.getElementById('questionnaire-reading').scrollTop>0);
  await b.locator('#questionnaire-dismiss').click();
  await b.locator('#source-philosophy').click();await b.locator('[data-philosophy-node="philosophy"]').waitFor();
  assert.equal(await b.locator('#questionnaire-dialog').getByRole('button',{name:'Edit wording'}).count(),0);
  await b.locator('#questionnaire-dismiss').click();
  await b.locator('#library-back-source').click();
  await b.locator('.compass-detail button:focus').filter({hasText:'Open worldview map'}).waitFor();
  assert.equal(await b.locator('#library-search').inputValue(),'AliCe');
  assert.equal(await b.locator('#discovery-compass').getAttribute('aria-pressed'),'true');
  assert(await b.locator('.compass-answers').getByText(note,{exact:true}).isVisible(),'Expanded answers survive a visit to the map');
  assert(!b.url().toLowerCase().includes('alice'),'A search term stays out of the shared URL');

  // The account's original empty starter can also start the pilot.
  const bobStarter=(await view(store,bob)).workspace.maps.find(m=>m.ownerId===bob.id);
  await visit(b,'map='+bobStarter.id);await b.locator('#map-questionnaire').click();
  await fillRatings(b,{4:3,5:3,6:3,9:3});await submit(b);await share(b);
  await b.locator('#questionnaire-view-map').click();
  for(const id of [4,5,9])await b.locator('#cards .node:not(.root)').getByText(PILOT_ITEMS[id-1].statement,{exact:true}).waitFor();
  await compass(b);
  await b.getByRole('button',{name:'2 maps at economic 0.0, social 0.0'}).click();
  const atPoint=b.getByRole('heading',{name:'Maps at this point'});
  await atPoint.waitFor();
  const beforeRefresh=await atPoint.elementHandle();
  await b.clock.fastForward(31000);
  await beforeRefresh.waitForElementState('hidden');
  await atPoint.waitFor();
  assert.equal(await b.locator('.compass-point').getAttribute('aria-pressed'),'true');
  assert.equal(await b.locator('.compass-map-choice').count(),2);
  const compare=b.locator('.compass-detail').getByRole('button',{name:'Compare with my map'});
  await b.locator('.compass-map-choice').filter({hasText:bobStarter.name}).click();
  assert.equal(await compare.count(),0,'The viewer’s own map has no compare-with-my-map shortcut');
  await b.getByRole('button',{name:'Maps at this point'}).click();
  await b.setViewportSize({width:320,height:568});
  await b.getByRole('button',{name:/^Alice survey map/}).click();
  await b.locator('.compass-detail h3').filter({hasText:name}).waitFor();
  assert(await b.locator('.compass-detail').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await compare.focus();await b.keyboard.press('Enter');
  await b.locator('#cancel-comparison-setup').waitFor();
  assert.equal(await b.locator('#compare-map-b').inputValue(),ready.id);
  assert(await b.locator('#compare-map-b').isDisabled(),'The selected shared map stays fixed');
  await b.locator('#cancel-comparison-setup').click();
  await b.locator('.compass-detail button:focus').filter({hasText:'Compare with my map'}).waitFor();
  await b.getByRole('button',{name:'Open worldview map'}).click();
  await b.locator('#reference-title').filter({hasText:name}).waitFor();
  await b.locator('#library-back-source').click();
  await b.locator('.compass-detail button:focus').filter({hasText:'Open worldview map'}).waitFor();
  await b.getByRole('button',{name:'Maps at this point'}).click();
  await atPoint.waitFor();
  assert.equal(await b.locator('.compass-map-choice').count(),2);
  await b.getByRole('button',{name:/^Alice survey map/}).click();
  await b.locator('.compass-answers summary').click();await b.getByText(note,{exact:true}).waitFor();
  await a.getByRole('button',{name:'Make map and answers private'}).click();
  await a.getByRole('button',{name:'Share map and questionnaire answers'}).waitFor();
  await b.clock.fastForward(31000);
  await b.getByRole('heading',{name:'Plotted maps',exact:true}).waitFor();
  assert.equal(await b.locator('.compass-map-choice').filter({hasText:name}).count(),0);
  assert.equal(await b.locator('.compass-point').getAttribute('aria-pressed'),'false');
  assert(!(await b.locator('#library-results').innerText()).includes(note));assert.equal(await find(bob,name),undefined);
  await b.clock.resume();
  await a.locator('#questionnaire-dismiss').click();

  await createPilot(a,'Just one axis');await fillRatings(a,{4:3,9:2});await submit(a);
  await a.getByText('Economic -2.5 (2/3) · Social Insufficient answers (0/3)',{exact:true}).waitFor();
  await share(a);await compass(b);
  assert.equal(await b.locator('.compass-map-choice').filter({hasText:'Just one axis'}).count(),0);
  await b.locator('#discovery-list').click();await b.locator('#library-results').getByText('Just one axis',{exact:true}).waitFor();
  await b.locator('#library-search').fill('one axis');
  await b.locator('#library-results').getByRole('button',{name:'View map',exact:true}).click();
  await b.locator('#library-back-source').click();
  await b.locator('#library-results button:focus').filter({hasText:'View map'}).waitFor();
  assert.equal(await b.locator('#library-search').inputValue(),'one axis');
  assert.equal(await b.locator('#discovery-list').getAttribute('aria-pressed'),'true');
  // An owner can retract the map before the reader returns to Explore.
  await b.keyboard.press('Enter');
  await b.locator('#reference-title').filter({hasText:'Just one axis'}).waitFor();
  await a.getByRole('button',{name:'Make map and answers private'}).click();
  await a.getByRole('button',{name:'Share map and questionnaire answers'}).waitFor();
  await b.locator('#library-back-source').click();
  await b.locator('#workspace-message').filter({hasText:/no longer available/}).waitFor();
  assert.equal(await b.locator('#library-search').inputValue(),'one axis');
  assert.equal(await b.locator('#library-results').getByText('Just one axis',{exact:true}).count(),0);
  assert(await b.locator('#discover-workspace').isHidden());

  // Returning later can add only the missing items. The original map, owner
  // and readers remain the same when the map becomes eligible for the Compass.
  const belief=PILOT_ITEMS.find(item=>!item.core&&item.frame==='philosophy');
  const response=a.locator('fieldset').filter({has:a.locator('#questionnaire-note-'+belief.id)});
  await share(a);
  const partial=await find(alice,'Just one axis');
  await a.locator('#questionnaire-dismiss').click();
  await a.reload();
  await a.locator('#map-questionnaire').click();
  await a.locator('#questionnaire-skipped').click();
  assert.equal(await a.locator('#questionnaire-rating-4,#questionnaire-rating-9').count(),0);
  assert.match(await a.locator('.questionnaire-audience').innerText(),/Shared with beta participants/);
  assert.equal(await a.locator('#questionnaire-add-answers').innerText(),'Add shared answers');
  assert.equal(await a.locator('#questionnaire-add-answers').getAttribute('aria-describedby'),'questionnaire-audience');
  await a.locator('#questionnaire-add-answers').click();
  assert.match(await a.locator('.questionnaire-error').innerText(),/at least one rating or note/);
  await fillRatings(a,{5:2});
  assert.equal(await a.locator('.questionnaire-error').innerText(),'');
  a.once('dialog',d=>d.dismiss());
  await a.locator('#questionnaire-skipped-cancel').click();
  assert.equal(await a.locator('#questionnaire-rating-5').inputValue(),'2');
  a.once('dialog',d=>d.accept());
  await a.locator('#questionnaire-skipped-cancel').click();
  await a.locator('#questionnaire-skipped:focus').waitFor();
  assert.deepEqual(await find(alice,'Just one axis'),partial);
  await a.locator('#questionnaire-skipped').click();
  assert.equal(await a.locator('#questionnaire-rating-5').inputValue(),'');
  await fillRatings(a,{5:3,6:3});
  await a.locator('.questionnaire-extra > summary').click();
  await response.locator('summary').click();
  await response.locator('textarea').fill('An added principle.');
  assert.equal(await a.locator('#questionnaire-progress').innerText(),'New answers 2/10 core · 1/18 optional');
  await a.locator('#questionnaire-add-answers').click();
  await a.getByText('Economic -2.5 (2/3) · Social 0 (2/3)',{exact:true}).waitFor();
  assert.equal(await a.locator('.questionnaire-added').innerText(),'Added 3 answers to your map.');
  assert.equal(await a.locator('#questionnaire-skipped').innerText(),'Answer skipped questions (25)');
  const updated=await find(alice,'Just one axis');
  assert.equal(updated.id,partial.id);assert.equal(updated.visibility,'shared');
  for(const original of partial.nodes)assert.deepEqual(updated.nodes.find(n=>n.id===original.id),original);
  assert.equal(updated.philosophyNodes.find(n=>n.questionnaireItem===belief.id).details,'An added principle.');
  await compass(b);
  await b.getByRole('button',{name:/Just one axis .*at economic -2.5, social 0.0/}).click();
  await b.locator('.compass-answers summary').click();await b.getByText('An added principle.',{exact:true}).waitFor();
  await a.locator('.questionnaire-answer').filter({hasText:belief.statement}).getByRole('button',{name:'Change my answer'}).click();
  assert.match(await a.locator('.questionnaire-audience').innerText(),/Shared with beta participants/);
  await a.locator('#questionnaire-dismiss').click();

  // A single note on an optional Philosophy statement creates no node in the three main frames.
  await a.setViewportSize({width:320,height:568});
  await createPilot(a,'One principle','outline');
  const firstStatement=await a.locator('#questionnaire-statement-1').boundingBox();
  assert(firstStatement.y+firstStatement.height<=(await a.locator('.questionnaire-actions').boundingBox()).y,'The first statement fits above the actions on a small phone');
  assert.match(await a.locator('.questionnaire-content').innerText(),/answer skipped questions later/);
  await a.locator('.questionnaire-extra > summary').click();
  await response.locator('summary').click();
  await response.locator('textarea').fill('This principle matters to me.');
  await progress(a,0,1);
  const fits=()=>a.locator('#questionnaire-dialog').evaluate(el=>[el,el.querySelector('.questionnaire-content')].every(box=>box.scrollWidth<=box.clientWidth+1));
  assert(await fits());
  await submit(a);
  assert(await fits());
  assert(await a.locator('.questionnaire-privacy').evaluate(panel=>panel.offsetHeight<=panel.closest('.questionnaire-content').clientHeight),
    'At normal text size, the sharing notice and action fit together on a small phone.');
  assert.match(await a.locator('.questionnaire-next').innerText(),/answers are in Philosophy/);
  await a.locator('#questionnaire-view-philosophy').click();
  const wording=a.locator('.questionnaire-answer').filter({hasText:belief.statement}).getByRole('button',{name:'Edit wording'});
  await wording.press('Enter');
  await a.locator('#philosophy-details').fill('This principle matters a great deal to me.');
  await a.locator('#philosophy-save').press('Enter');
  await wording.waitFor();assert(await wording.evaluate(el=>document.activeElement===el));
  await a.locator('#questionnaire-dismiss').click();
  await a.locator('#map-questionnaire').click();
  await a.getByRole('heading',{name:'Questionnaire results'}).waitFor();
  assert.equal(await a.locator('.questionnaire-next').count(),0,'Reopening results does not repeat the submission prompt');
  await a.locator('#questionnaire-skipped').click();
  assert(await fits());
  assert.equal(await a.locator('#questionnaire-add-answers').innerText(),'Add answers');
  assert.equal(await response.count(),0,'The note-only answer is already complete');
  await fillRatings(a,Object.fromEntries(PILOT_ITEMS.filter(i=>i.core).map(i=>[i.id,3])));
  await a.locator('#questionnaire-add-answers').click();
  await a.locator('#questionnaire-skipped').click();
  assert.equal(await a.locator('#questionnaire-progress').innerText(),'New answers 0/17 optional');
  assert(await a.locator('.questionnaire-extra[open]').isVisible());
  await fillRatings(a,Object.fromEntries(PILOT_ITEMS.filter(i=>!i.core&&i!==belief).map(i=>[i.id,3])));
  await a.locator('#questionnaire-add-answers').click();
  await a.getByRole('heading',{name:'Questionnaire results'}).waitFor();
  assert.equal(await a.locator('#questionnaire-skipped').count(),0);
  assert.equal(await a.locator('.questionnaire-answer').count(),PILOT_ITEMS.length);
  const last=a.locator('.questionnaire-answer').last().getByRole('button',{name:'Change my answer'});
  await last.press('Enter');
  await fillRatings(a,{30:4});
  await a.locator('#questionnaire-edit-save').press('Enter');
  await last.waitFor();assert(await last.evaluate(el=>document.activeElement===el));
  assert.equal(await find(bob,'One principle'),undefined);
  await a.locator('#questionnaire-dismiss').click();

  // A phone may lose the connection before the save or only lose the
  // response. Both retries must leave one private answer on the map.
  for(const committed of [false,true]){
    const name=committed?'Lost reply':'Interrupted save';
    const starter=a.waitForResponse(r=>r.url()===origin+'/api/workspace'&&r.request().method()==='PUT');
    await createPilot(a,name,'outline');
    assert((await starter).ok());
    await fillRatings(a,{1:3});
    await a.locator('fieldset').filter({has:a.locator('#questionnaire-rating-1')}).locator('summary').click();
    await a.locator('#questionnaire-note-1').fill(note);
    let writes=0;
    const interrupt=async route=>{
      if(route.request().method()!=='PUT'||++writes>1)return route.continue();
      if(committed)assert((await route.fetch()).ok());
      await route.abort('internetdisconnected');
    };
    await a.route('**/api/workspace',interrupt);
    await a.locator('#questionnaire-submit').click();
    await a.locator('.questionnaire-error[role=alert]').filter({hasText:/Your answers are still here.*try again/}).waitFor();
    assert.equal(await active(a),'questionnaire-submit');
    assert.equal(await a.locator('#questionnaire-rating-1').inputValue(),'3');
    assert.equal(await a.locator('#questionnaire-note-1').inputValue(),note);
    assert(await fits());
    await submit(a);
    await a.unroute('**/api/workspace',interrupt);
    assert.equal(writes,committed?1:2);
    const saved=await find(alice,name);
    assert.equal(saved.visibility,'private');
    assert.deepEqual(saved.nodes.filter(n=>n.questionnaireItem).map(n=>n.questionnaireItem),[1]);
    assert.equal(await find(bob,name),undefined);
    await a.locator('#questionnaire-dismiss').click();
  }

  env.SIGNUP_MODE='invite';env.BETA_INVITE_EMAILS='alice@example.test,bob@example.test';
  await createPilot(a,'First outline node','outline');
  await a.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  await a.locator('#questionnaire-jump').press('Enter');
  await a.keyboard.press('Tab');await a.keyboard.press('Enter');
  assert.equal(await active(a),'questionnaire-rating-1');
  assert(await fits());
  assert(await a.locator('.questionnaire-content').evaluate(el=>el.clientHeight>=el.scrollHeight-1),
    'Magnified text uses one scrolling surface, without a tiny inner viewport.');
  await a.keyboard.press('3');
  await a.getByText('Neither agree nor disagree',{exact:true}).filter({visible:true}).waitFor();
  await a.locator('#questionnaire-rating-1').selectOption('');
  await a.evaluate(()=>{document.documentElement.style.fontSize='';});
  await a.setViewportSize({width:568,height:320});
  await a.locator('#questionnaire-submit').click();
  const alert=await a.locator('.questionnaire-error').boundingBox();
  assert(alert.y>=0&&alert.y+alert.height<=(await a.locator('.questionnaire-actions').boundingBox()).y+1,'Landscape errors are visible above the controls');
  await fillRatings(a,{1:4});await submit(a);
  const inviteNotice=await a.locator('#questionnaire-share-details').innerText();
  assert.match(inviteNotice,/invitation to join the beta.*current and future beta members/);
  assert.doesNotMatch(inviteNotice,/anyone can join/i);
  assert.equal(await a.locator('#questionnaire-view-philosophy').count(),0);
  await a.locator('#questionnaire-view-map').click();
  await a.locator('#editor-main [data-outline-node]:focus').filter({hasText:PILOT_ITEMS[0].statement}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  console.log('Questionnaire browser: drafts, returning to skipped questions, mobile Outline, Philosophy, score edits, published notes, List and Compass returns, coincident points, retraction and partial coverage passed.');
}catch(error){
  const states=await Promise.all(pages.map(async page=>({url:page.url(),dialog:(await page.locator('dialog[open]').allTextContents()).map(s=>s.slice(-500)),status:await page.locator('#storage-status').allTextContents(),library:(await page.locator('#library-results').allTextContents()).map(s=>s.slice(0,500)),points:await page.locator('.compass-point').evaluateAll(marks=>marks.map(mark=>mark.title))})));
  console.error(JSON.stringify({states,errors,failures},null,2));throw error;
}finally{starterSave.resolve();await browser.close();await new Promise(done=>server.close(done));}
