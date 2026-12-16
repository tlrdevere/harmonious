import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {alice,memoryStore,seedActor,view} from './accounts.test.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const assets=await clientAssets(),store=memoryStore();
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
let actor=alice;
const auth={identify:async()=>({actor,cookies:[]}),logout:async()=>{actor=null;return [];}};
await seedActor(store,alice);
const map=(await view(store,alice)).workspace.maps[0];

const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors=[],writes=[];
  let failSave=true;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    if(req.method()==='PUT'&&url.pathname==='/api/workspace'){
      writes.push(...req.postDataJSON().changes.map(r=>r.kind));
      if(failSave){
        failSave=false;
        return route.fulfill({status:503,json:{error:'Temporary test outage'}});
      }
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    if(!response.ok)errors.push([url.pathname,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  await page.goto(env.APP_ORIGIN+'/#map='+map.id+'&layout=outline');
  const summary=page.locator('.account-menu > summary'),open=page.locator('.account-menu[open]');
  const press=key=>page.keyboard.press(key);
  const focused=async target=>assert(await target.evaluate(el=>el===document.activeElement),'Expected focus on '+target);
  const visibleFocus=async()=>{
    assert(await page.evaluate(()=>{
      const el=document.activeElement,container=el.closest('.account-menu-content,dialog');
      if(!container||!el.matches(':focus-visible'))return false;
      const rect=el.getBoundingClientRect(),bounds=container.getBoundingClientRect();
      const style=getComputedStyle(el),ring=parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
      return ring>0&&rect.top-ring>=Math.max(0,bounds.top)&&rect.bottom+ring<=Math.min(innerHeight,bounds.bottom)&&
        rect.left-ring>=Math.max(0,bounds.left)&&rect.right+ring<=Math.min(innerWidth,bounds.right);
    }),'The whole keyboard focus ring should be visible.');
  };
  const tabTo=async id=>{
    for(let steps=0;steps<12;steps++){
      await press('Tab');await visibleFocus();
      if(await page.locator('#'+id+':focus').count())return;
    }
    assert.fail('Could not tab to '+id);
  };
  const checkDismissal=async()=>{
    await summary.focus();await press('Enter');await open.waitFor();
    await press('Tab');await visibleFocus();await press('Escape');
    assert.equal(await open.count(),0);await focused(summary);
    await press('Enter');await press('Shift+Tab');
    assert.equal(await open.count(),0,'Tabbing out dismisses the account menu');
    assert(!await summary.evaluate(el=>el===document.activeElement));
  };
  await summary.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await checkDismissal();

  // Leave room for just a few controls, as on a small landscape screen.
  await page.setViewportSize({width:320,height:320});
  await checkDismissal();
  const profile=page.getByRole('dialog',{name:'Change display name'});
  const name=profile.getByRole('textbox',{name:'Display name'});
  const editName=async()=>{
    await summary.focus();await press('Enter');await tabTo('change-display-name');await press('Enter');
    await profile.waitFor();await focused(name);await visibleFocus();
    assert.equal(await open.count(),0);
  };
  await editName();await press('Escape');await focused(summary);
  await page.addStyleTag({content:'html{font-size:24px!important}'});
  await editName();await tabTo('display-name-cancel');await press('Enter');await focused(summary);
  await editName();await name.fill('   ');await tabTo('display-name-save');await press('Enter');
  assert.equal(await name.getAttribute('aria-invalid'),'true');await focused(name);
  assert.deepEqual(writes,[]);
  await name.fill('Robin');await tabTo('display-name-save');await press('Enter');
  await profile.getByRole('status').filter({hasText:'Temporary test outage'}).waitFor();
  await focused(name);assert.equal(await name.inputValue(),'Robin');
  await press('Enter');await profile.waitFor({state:'hidden'});await focused(summary);
  assert.equal(await summary.innerText(),'Robin');

  const settings=page.getByRole('button',{name:/^Map settings/});
  await settings.focus();await press('Enter');
  const dialog=page.getByRole('dialog',{name:'Map name and sharing'});
  const title=dialog.getByRole('textbox',{name:'Map name'}),sharing=dialog.getByRole('combobox',{name:'Who can see this map?'});
  await focused(title);await press('Tab');await focused(sharing);await visibleFocus();
  await press('End');assert.equal(await sharing.inputValue(),'shared');
  await press('Shift+Tab');await focused(title);await press('Enter');await focused(sharing);
  await tabTo('confirm-map');await press('Escape');await focused(settings);
  assert.deepEqual(writes,['profile','profile']);
  assert.equal((await view(store,alice)).workspace.maps.find(m=>m.id===map.id).visibility,'private');

  await summary.focus();await press('Enter');await tabTo('account-signout');await press('Enter');
  await page.locator('#home-signin').waitFor();
  assert.equal(actor,null);assert.deepEqual(errors,[]);
  console.log('Account keyboard checks passed for Escape, tabbing, profile edits and retries, sharing, narrow focus and sign-out.');
}finally{await browser.close();}
