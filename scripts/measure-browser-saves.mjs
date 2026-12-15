// Opt-in two-tab autosave and recovery check against disposable PostgreSQL.
// Both tabs must reach commit before either write can proceed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {clientAssets} from './client-assets.mjs';
import {fixture,bob} from '../tests/facilitation-fixture.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {handleAccountAPI,saveAccountChanges} from '../worker/account-api.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const assets=await clientAssets();
const {store,db,env,auth}=await fixture();

async function trial(browser,ids){
  const same=ids[0]===ids[1],errors=[],generations=[];
  const names=same?['Weekday changes','Weekend changes']:['Weekday service','Weekend service'];
  const before=await store.accountSnapshot(bob.id);
  const ctx=await browser.newContext();
  ctx.setDefaultTimeout(15000);
  const {promise:ready,resolve:release}=Promise.withResolvers();
  const bridge={...store,async commit(...args){
    generations.push(args[1]);
    if(generations.length===2)release();
    await ready;
    return store.commit(...args);
  }};
  try{
    await ctx.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==env.APP_ORIGIN)return route.abort();
      if(!url.pathname.startsWith('/api/')){
        const asset=assets[url.pathname];
        return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
      }
      const res=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),
        env,{store:bridge,auth:auth(bob)});
      return route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
    });
    const tabs=await Promise.all(ids.map(async(id,i)=>{
      const page=await ctx.newPage();
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(env.APP_ORIGIN+'/#map='+id);
      const name=before.records.find(r=>r.kind==='map'&&r.id===id).value.name;
      await page.locator('#map-heading').filter({hasText:name}).waitFor();
      await page.locator('#storage-status').filter({hasText:'All changes saved'}).waitFor({state:'attached'});
      await page.locator('#map-settings').click();
      await page.locator('#map-name-input').fill(names[i]);
      return page;
    }));
    const codes=await Promise.all(tabs.map(async(page,i)=>{
      const pending=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='PUT');
      await page.locator('#confirm-map').click();
      const response=await pending;
      assert.deepEqual(response.request().postDataJSON().changes.map(c=>c.id),[ids[i]]);
      return response.status();
    }));
    assert.deepEqual(generations,[before.revision,before.revision]);
    assert.deepEqual([...codes].sort(),same?[200,409]:[200,200]);
    const saved=await store.accountSnapshot(bob.id);
    assert.equal(saved.revision,before.revision+(same?1:2));
    for(const [i,page] of tabs.entries()){
      const name=saved.records.find(r=>r.kind==='map'&&r.id===ids[i]).value.name;
      if(codes[i]===200){
        assert.equal(name,names[i]);
        continue;
      }
      await page.locator('#storage-status').filter({hasText:'Save needs attention'}).waitFor({state:'attached'});
      assert.equal(await page.locator('#map-heading').textContent(),names[i]);
      const pending=page.waitForEvent('download');
      await page.locator('.account-controls>summary').click();
      await page.locator('#download-workspace').click();
      const file=await pending,backup=JSON.parse(await readFile(await file.path(),'utf8'));
      await file.delete();
      assert.equal(backup.maps.find(m=>m.id===ids[i]).name,names[i]);
      assert.notEqual(name,names[i]);
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({sameMap:same,codes,committed:saved.revision-before.revision,draftsRecovered:codes.filter(c=>c===409).length}));
  }finally{
    release();
    await ctx.close();
  }
}

let browser;
try{
  browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER});
  const extra=initialAccountChanges(bob)[1];
  extra.value.name='Second map';
  await saveAccountChanges(store,bob.id,[extra]);
  const ids=(await store.accountSnapshot(bob.id)).records.filter(r=>r.kind==='map').map(r=>r.id);
  assert.equal(ids.length,2);
  await trial(browser,ids);
  await trial(browser,[ids[0],ids[0]]);
}finally{
  await browser?.close();
  await db.close();
}
