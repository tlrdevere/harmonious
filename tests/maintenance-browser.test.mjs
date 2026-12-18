// Offline rehearsal. Intercept every request, including those from a second tab.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {cloudflareBundle} from '../scripts/build-cloudflare.mjs';
import {moduleDigest} from '../scripts/worker-74.mjs';
import {maintenanceResponse} from '../scripts/maintenance-fixture.mjs';
import {addNode,alice,edit,memoryStore,seedActor,view} from './accounts.test.mjs';

const origin='https://harmonious.example.test';
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://database.example.test',SIGNUP_MODE:'invite',
  BETA_INVITE_EMAILS:'alice@example.test',
  SUPABASE_PUBLISHABLE_KEY:'fictional-public',SUPABASE_SECRET_KEY:'fictional-private'};
// The default suite needs no Git history. Optionally start from the exact
// historical module built locally using docs/post-roadmap/worker-73-build.md.
const upgrade=process.argv[2]==='--from-worker-74';
assert(process.argv.length===(upgrade?4:2),'Pass --from-worker-74 and the path to the reconstructed Worker, or no arguments.');
const loadWorker=async bytes=>(await import('data:text/javascript;base64,'+Buffer.from(bytes).toString('base64'))).default;
const candidate=await loadWorker(await cloudflareBundle());
let initial=candidate;
if(upgrade){
  const bytes=await readFile(process.argv[3]);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),moduleDigest,'Expected the reviewed Worker 74 bytes.');
  initial=await loadWorker(bytes);
}
const errors=[];
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});

async function inView(locator){
  await locator.waitFor();
  assert(await locator.evaluate(node=>{
    const box=node.getBoundingClientRect();
    return box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth;
  }),'Expected '+locator+' in the viewport.');
}

async function rehearse(layout,conflict=false){
  const phone=layout==='outline',store=memoryStore();
  await seedActor(store,alice);
  let nodeId;
  await edit(store,alice,workspace=>{nodeId=addNode(workspace,alice,'School routes').id;});
  const mapId=(await view(store,alice)).workspace.maps[0].id;
  const url=origin+'/#map='+mapId;
  let stage='current';
  globalThis.fetch=async(input,init)=>{
    const request=new Request(input,init),destination=new URL(request.url);
    if(destination.origin!==env.SUPABASE_URL||stage==='pause'){
      errors.push('Unexpected provider request');
      throw Error('Unavailable');
    }
    if(destination.pathname==='/auth/v1/user'&&request.headers.get('authorization')==='Bearer fixture'){
      return Response.json({id:alice.id,user_metadata:{display_name:alice.name},email:'alice@example.test',email_confirmed_at:'2026-01-01T00:00:00Z'});
    }
    const body=await request.json();
    switch(destination.pathname){
      case '/rest/v1/rpc/harmonious_snapshot':return Response.json(await store.snapshot());
      case '/rest/v1/rpc/harmonious_account_snapshot':return Response.json({...await store.snapshot(),next:null});
      case '/rest/v1/rpc/harmonious_commit':
      case '/rest/v1/rpc/harmonious_commit_independent':return Response.json(await store.commit(body.p_actor,body.p_generation,body.p_changes));
      case '/rest/v1/rpc/harmonious_activity_snapshot':return Response.json(await store.activity(body.p_actor,'snapshot',{}));
      case '/rest/v1/rpc/harmonious_activity':return Response.json(await store.activity(body.p_actor,body.p_command,body.p_input));
      default:errors.push('Unexpected RPC '+destination.pathname);throw Error('Offline rehearsal');
    }
  };
  const context=await browser.newContext({viewport:{width:phone?390:1280,height:844},
    isMobile:phone,hasTouch:phone,reducedMotion:'reduce',serviceWorkers:'block'});
  await context.addCookies([{name:'__Host-harmonious-access',value:'fixture',url:origin+'/',secure:true,httpOnly:true}]);
  context.setDefaultTimeout(10000);
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
  const saves=[];
  await context.route('**/*',async route=>{
    const request=route.request(),{origin:destination,pathname}=new URL(request.url());
    if(destination!==origin){
      errors.push('Unexpected browser destination');
      return route.abort();
    }
    const method=request.method();
    const input=new Request(request.url(),{
      method,headers:await request.allHeaders(),body:request.postDataBuffer()
    });
    const response=stage==='pause'&&pathname.startsWith('/api/')?maintenanceResponse(input):
      await (stage==='candidate'?candidate:initial).fetch(input,env);
    if(pathname==='/api/workspace'&&method==='PUT')saves.push({status:response.status,batch:request.postDataJSON()});
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });

  const tab=await context.newPage();
  await tab.goto(url);
  await tab.locator('body[data-presentation="'+layout+'"]').waitFor();
  if(phone){
    const node=tab.locator('#outline-map [data-outline-node="'+nodeId+'"]');
    if(!upgrade)await node.getByRole('button',{name:'Open node',exact:true}).tap();
    await (upgrade?node:tab.locator('#outline-map-detail')).getByRole('button',{name:'Edit',exact:true}).tap();
  }else{
    await tab.locator('#all').click();
    await tab.locator('#cards .node[data-id="'+nodeId+'"] .node-main').press('Enter');
    await tab.locator('.on-map-actions').getByRole('button',{name:'Edit',exact:true}).click();
  }
  const before=await store.snapshot(),title='Safer routes to school',summary='Add a marked crossing.';
  stage='pause';
  await tab.locator('#title').fill(title);
  await tab.locator('#summary').fill(summary);
  await tab.locator('#edit-form button[type=submit]').click();
  const warning=tab.locator('#workspace-message');
  await warning.filter({hasText:/maintenance.*retry/i}).waitFor();
  if(phone&&!upgrade){
    // The page-level notice can be above the editor. The inline save
    // warning and retry must remain usable without scrolling back up.
    await inView(tab.locator('.outline-save-state').filter({hasText:/attention|maintenance/i}));
    await inView(tab.locator('.outline-editor-bar').getByRole('button',{name:'Retry save'}));
  }
  if(phone)await warning.scrollIntoViewIfNeeded();
  await inView(warning);
  assert.deepEqual(saves.map(save=>save.status),[503]);
  assert.equal(await tab.locator('#storage-status').getAttribute('data-state'),'dirty');

  // Closing a dirty tab in Chromium offers a chance to keep editing.
  const pendingDialog=tab.waitForEvent('dialog');
  await tab.close({runBeforeUnload:true});
  const dialog=await pendingDialog;
  assert.equal(dialog.type(),'beforeunload');
  await dialog.dismiss();
  assert(!tab.isClosed());

  const arriving=await context.newPage();
  await arriving.goto(url);
  await arriving.locator(upgrade?'#account-feedback':'#home-status').filter({hasText:/maintenance.*retry/i}).waitFor();
  if(!upgrade)await arriving.locator('#home-retry').waitFor();
  assert.deepEqual(await store.snapshot(),before,'No saved record changed during maintenance.');

  await tab.bringToFront();
  assert.equal(await tab.locator('#title').inputValue(),title);
  assert.equal(await tab.locator('#summary').inputValue(),summary);
  const inline=phone&&!upgrade;
  if(!inline)await tab.locator('.account-menu > summary').click();
  const retry=tab.locator(inline?'.outline-editor-bar':'.account-menu').getByRole('button',{name:'Retry save'});
  await retry.waitFor();
  stage='candidate';
  if(conflict)await edit(store,alice,workspace=>{workspace.maps[0].name='Concurrent revision';});
  const beforeRetry=await store.snapshot();
  if(phone)await retry.tap();
  else await retry.click();
  if(conflict){
    await warning.filter({hasText:/changed in another session/i}).waitFor();
    assert.deepEqual(saves.map(save=>save.status),[503,409]);
    assert.deepEqual(saves[1].batch,saves[0].batch);
    assert.equal(await tab.locator('#title').inputValue(),title);
    assert.equal(await tab.locator('#summary').inputValue(),summary);
    assert.equal(await tab.locator('#storage-status').getAttribute('data-state'),'dirty');
    assert.deepEqual(await store.snapshot(),beforeRetry);
    await context.close();
    return;
  }
  await tab.waitForFunction(()=>document.getElementById('storage-status').textContent==='All changes saved');
  await warning.waitFor({state:'hidden'});

  await arriving.bringToFront();
  if(upgrade)await arriving.reload();
  else await arriving.locator('#home-retry').click();
  if(!phone)await arriving.locator('#all').click();
  await arriving.locator(phone?'#outline-map [data-outline-node="'+nodeId+'"]':'#cards .node[data-id="'+nodeId+'"]')
    .filter({hasText:title}).waitFor();
  assert.deepEqual(saves.map(save=>save.status),[503,200]);
  assert.deepEqual(saves[1].batch,saves[0].batch,'Retry submitted the pending edit unchanged.');
  assert.equal((await store.snapshot()).revision,before.revision+1,'One commit after maintenance.');
  const saved=(await view(store,alice)).workspace.maps[0].nodes.find(node=>node.id===nodeId);
  assert.equal(saved.title,title);
  assert.equal(saved.summary,summary);
  await context.close();
}

const originalFetch=globalThis.fetch;
try{
  for(const layout of ['outline','canvas']){
    await rehearse(layout);
    await rehearse(layout,true);
  }
  assert.deepEqual(errors,[]);
  console.log((upgrade?'Worker 74 upgrade':'Candidate maintenance')+
    ' passed on phone Outline and desktop Canvas. Retry saved once. Conflicts preserved both the draft and the newer map.');
}finally{
  globalThis.fetch=originalFetch;
  await browser.close();
}
