// Offline rehearsal. Intercept every request, including those from a second tab.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {maintenanceResponse} from '../scripts/maintenance-fixture.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {addNode,alice,edit,memoryStore,seedActor,view} from './accounts.test.mjs';

const origin='https://harmonious.example.test';
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://database.example.test',SIGNUP_MODE:'public',
  SUPABASE_PUBLISHABLE_KEY:'fictional-public',SUPABASE_SECRET_KEY:'fictional-private'};
const assets=await clientAssets(),errors=[];
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});

async function inView(locator){
  await locator.waitFor();
  assert(await locator.evaluate(node=>{
    const box=node.getBoundingClientRect();
    return box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth;
  }),'Expected '+locator+' in the viewport.');
}

async function rehearse(layout){
  const phone=layout==='outline',store=memoryStore();
  await seedActor(store,alice);
  let nodeId;
  await edit(store,alice,workspace=>{nodeId=addNode(workspace,alice,'School routes').id;});
  const mapId=(await view(store,alice)).workspace.maps[0].id;
  const url=origin+'/#map='+mapId;
  const auth={async identify(){return {actor:alice,cookies:[]};}};
  const context=await browser.newContext({viewport:{width:phone?390:1280,height:844},
    isMobile:phone,hasTouch:phone,reducedMotion:'reduce',serviceWorkers:'block'});
  context.setDefaultTimeout(10000);
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
  let paused=false;
  const saves=[];
  await context.route('**/*',async route=>{
    const request=route.request(),{origin:destination,pathname}=new URL(request.url());
    if(destination!==origin){
      errors.push('Unexpected browser destination');
      return route.abort();
    }
    if(!pathname.startsWith('/api/')){
      const asset=assets[pathname];
      return route.fulfill(asset?{contentType:asset.type,body:asset.body}:{status:404});
    }
    const method=request.method();
    const input=new Request(request.url(),{
      method,headers:await request.allHeaders(),body:request.postDataBuffer()
    });
    const response=paused?maintenanceResponse(input):await handleAccountAPI(input,env,{store,auth});
    if(pathname==='/api/workspace'&&method==='PUT')saves.push({status:response.status,batch:request.postDataJSON()});
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  });

  const tab=await context.newPage();
  await tab.goto(url);
  await tab.locator('body[data-presentation="'+layout+'"]').waitFor();
  if(phone){
    await tab.locator('#outline-map [data-outline-node="'+nodeId+'"]').getByRole('button',{name:'Open node',exact:true}).tap();
    await tab.locator('#outline-map-detail').getByRole('button',{name:'Edit',exact:true}).tap();
  }else{
    await tab.locator('#all').click();
    await tab.locator('#cards .node[data-id="'+nodeId+'"] .node-main').press('Enter');
    await tab.locator('.on-map-actions').getByRole('button',{name:'Edit',exact:true}).click();
  }
  const before=await store.snapshot(),title='Safer routes to school',summary='Add a marked crossing.';
  paused=true;
  await tab.locator('#title').fill(title);
  await tab.locator('#summary').fill(summary);
  await tab.locator('#edit-form button[type=submit]').click();
  const warning=tab.locator('#workspace-message');
  await warning.filter({hasText:/maintenance.*retry/i}).waitFor();
  if(phone){
    // The page-level notice can be above the editor. The inline save
    // warning and retry must remain usable without scrolling back up.
    await inView(tab.locator('.outline-save-state').filter({hasText:/attention|maintenance/i}));
    await inView(tab.locator('.outline-editor-bar').getByRole('button',{name:'Retry save'}));
    await warning.scrollIntoViewIfNeeded();
  }
  await inView(warning);
  assert.deepEqual(saves.map(save=>save.status),[503]);
  assert.equal(await tab.locator('#storage-status').getAttribute('data-state'),'dirty');

  const arriving=await context.newPage();
  await arriving.goto(url);
  await arriving.locator('#home-status').filter({hasText:/maintenance.*retry/i}).waitFor();
  await arriving.locator('#home-retry').waitFor();
  assert.deepEqual(await store.snapshot(),before,'No saved record changed during maintenance.');

  await tab.bringToFront();
  assert.equal(await tab.locator('#title').inputValue(),title);
  assert.equal(await tab.locator('#summary').inputValue(),summary);
  if(!phone)await tab.locator('.account-menu > summary').click();
  const retry=tab.locator(phone?'.outline-editor-bar':'.account-menu').getByRole('button',{name:'Retry save'});
  await retry.waitFor();
  paused=false;
  if(phone)await retry.tap();
  else await retry.click();
  await tab.waitForFunction(()=>document.getElementById('storage-status').textContent==='All changes saved');
  await warning.waitFor({state:'hidden'});

  await arriving.bringToFront();
  await arriving.locator('#home-retry').click();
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
  globalThis.fetch=async()=>{errors.push('Unexpected provider request');throw Error('Offline rehearsal');};
  await rehearse('outline');
  await rehearse('canvas');
  assert.deepEqual(errors,[]);
  console.log('Maintenance passed on phone Outline and desktop Canvas. A pending edit saved once after retry and a second tab reopened the saved map.');
}finally{
  globalThis.fetch=originalFetch;
  await browser.close();
}
