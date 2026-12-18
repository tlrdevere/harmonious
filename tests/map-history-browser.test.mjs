import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {alice,bob,addNode,edit,memoryStore,seedActor,view} from './accounts.test.mjs';

const store=memoryStore(),assets=await clientAssets(),errors=[];
for(const actor of [alice,bob])await seedActor(store,actor);
let mapId,nodeId,secondId;
const initial='A private first draft',second='Reduce traffic on school streets',third='Create safer routes to school';
const longText='Keep the routes accessible. <b>Plan</b> '+ 'x'.repeat(130);
await edit(store,alice,workspace=>{
  const map=workspace.maps.find(m=>m.ownerId===alice.id);
  mapId=map.id;
  nodeId=addNode(workspace,alice,initial).id;
  const other=addNode(workspace,alice,'A second original');
  secondId=other.id;
  other.title='A second revised node';
  synchronizeIdeas(workspace,map);
});
const auth={
  async identify(request){
    const name=request.headers.get('cookie')?.match(/fixture=(alice|bob)/)?.[1];
    return {actor:name==='alice'?alice:name==='bob'?bob:null,cookies:[]};
  },
  async logout(){return ['fixture=; Max-Age=0; Path=/'];}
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
    const result=await handleAccountAPI(new Request(url,{method:req.method,headers:req.headers,body:raw||undefined}),env,{store,auth});
    if(!result.ok)errors.push([url.pathname,result.status]);
    res.writeHead(result.status,{...Object.fromEntries(result.headers),'set-cookie':result.headers.getSetCookie()});
    res.end(await result.text());
  }catch(error){errors.push(error.message);res.writeHead(500);res.end();}
});
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-private',SIGNUP_MODE:'public'};
async function session(width,user){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700,reducedMotion:'reduce'});
  await page.context().addCookies([{name:'fixture',value:user,url:origin}]);
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  return page;
}
const dialog=page=>page.locator('#map-history-dialog');
async function compare(page){
  await page.locator('#map-history').click();
  await dialog(page).waitFor();
  assert.equal(await page.locator('#history-node').inputValue(),nodeId);
  assert.equal(await page.locator('#history-change').inputValue(),'3');
  assert.equal(await page.locator('.history-before p').first().textContent(),second);
  assert.equal(await page.locator('.history-after p').first().textContent(),third);
  assert.equal(await page.locator('.history-after p').last().textContent(),longText);
  assert.equal(await page.locator('.history-after b').count(),0);
  assert(await page.evaluate(()=>['html','#map-history-dialog','.map-switcher'].every(selector=>{
    const el=document.querySelector(selector);return el.scrollWidth<=el.clientWidth+1;
  })));
  await page.locator('#history-change').selectOption('2');
  assert.equal(await page.locator('.history-before p').textContent(),initial);
  assert.equal(await page.locator('.history-after p').textContent(),second);
  await page.locator('#history-node').selectOption(secondId);
  assert.equal(await page.locator('.history-before p').textContent(),'A second original');
  assert.equal(await page.locator('.history-after p').textContent(),'A second revised node');
  await page.locator('#history-node').selectOption(nodeId);
  assert.equal(await page.locator('#history-change').inputValue(),'3');
}
try{
  const phone=await session(320,'alice');
  await phone.goto(origin+'/#map='+mapId);
  await phone.locator('#map-history').waitFor();
  await phone.locator('#outline-map [data-outline-node="'+nodeId+'"]').getByRole('button',{name:'Open node',exact:true}).click();
  await phone.locator('#outline-map-detail').getByRole('button',{name:'Edit',exact:true}).click();
  let failWrite=true;
  await phone.route('**/api/workspace',async route=>{
    if(!failWrite||route.request().method()!=='PUT')return route.continue();
    failWrite=false;
    await route.fulfill({status:503,json:{error:'Try saving again.'}});
  });
  for(const title of [second,third]){
    await phone.locator('#title').fill(title);
    if(title===third)await phone.locator('#summary').fill(longText);
    await phone.locator('#edit-form button[type=submit]').click();
    if(title===second){
      const retry=phone.locator('.outline-editor-bar').getByRole('button',{name:'Retry save'});
      await retry.waitFor();
      assert.equal(await phone.locator('#map-history').isVisible(),false);
      await retry.tap();
    }
    await phone.waitForFunction(()=>document.getElementById('storage-status').textContent==='All changes saved');
    assert(await phone.locator('#map-history').isVisible());
  }
  await phone.locator('.node-face-done').click();
  const revision=(await store.snapshot()).revision;
  await compare(phone);
  await dialog(phone).getByRole('button',{name:'Close'}).tap();
  assert.equal(await dialog(phone).textContent(),'');
  await phone.close();

  const desktop=await session(1280,'alice');
  await desktop.goto(origin+'/#map='+mapId);
  await desktop.locator('body[data-presentation="canvas"]').waitFor();
  await compare(desktop);
  await desktop.keyboard.press('Escape');
  await desktop.waitForFunction(()=>!document.querySelector('#map-history-dialog').childElementCount);
  assert.equal(await desktop.evaluate(()=>document.activeElement.id),'map-history');
  assert.equal((await store.snapshot()).revision,revision,'Reviewing changes is read-only.');
  await desktop.locator('.account-menu > summary').click();
  await desktop.locator('#account-signout').click();
  await desktop.locator('body.account-locked').waitFor();
  assert.equal(await desktop.locator('#map-history').isVisible(),false);

  await edit(store,alice,workspace=>{workspace.maps.find(m=>m.id===mapId).visibility='shared';});
  const reader=await view(store,bob),bobMap=reader.workspace.maps.find(m=>m.ownerId===bob.id);
  assert(!JSON.stringify(reader).includes(initial));
  const visitor=await session(390,'bob');
  await visitor.goto(origin+'/#source='+mapId+'&node='+nodeId+'&layout=outline');
  await visitor.locator('#outline-source').waitFor();
  assert.equal(await visitor.locator('#map-history').isVisible(),false);
  assert.equal(await dialog(visitor).textContent(),'');
  await visitor.goto(origin+'/#map='+bobMap.id);
  await visitor.locator('#map-history').click();
  assert.match(await dialog(visitor).innerText(),/No earlier wording/);
  assert(!(await dialog(visitor).textContent()).includes(third));
  assert.deepEqual(errors,[]);
  console.log('Wording history passed on signed-in mobile Outline and desktop, including viewer isolation and sign-out.');
}finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
