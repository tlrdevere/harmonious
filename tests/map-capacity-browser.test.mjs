import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {handleAccountAPI,saveAccountChanges} from '../worker/account-api.mjs';
import {alice,bob,memoryStore,seedActor,view} from './accounts.test.mjs';
import {openPortable} from './open-portable.mjs';

const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT));
const assets=await clientAssets(),store=memoryStore(),errors=[];
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test-public',SUPABASE_SECRET_KEY:'test-server',SIGNUP_MODE:'public'};
const auth={identify:async()=>({actor:bob,cookies:[]})};
await seedActor(store,alice);
// Make Bob participant 501 as well as the owner of map 101. These profiles
// represent people who have emptied their libraries.
for(let i=0;i<499;i++){
  const person={id:crypto.randomUUID(),name:'Reader '+i};
  await store.commit(person.id,i+1,[initialAccountChanges(person)[0]]);
}
await saveAccountChanges(store,alice.id,Array.from({length:99},(_,i)=>{
  const change=initialAccountChanges(alice)[1];
  Object.assign(change.value,{name:'Shared map '+i,visibility:'shared'});
  return change;
}));

const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER});
try{
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==env.APP_ORIGIN)return route.abort();
    if(!url.pathname.startsWith('/api/')){
      const asset=assets[url.pathname];
      return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
    }
    const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
    if(!response.ok)errors.push([url.pathname,response.status]);
    await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });

  // The starter is map 101 installation-wide, but only Bob's 100th visible map.
  await page.goto(env.APP_ORIGIN+'/#library=maps');
  await page.locator('#library-create').getByRole('button',{name:'Create map',exact:true}).click();
  await page.locator('#map-name-input').fill('Private questionnaire');
  await page.locator('#map-start-input').selectOption('questionnaire');
  await page.locator('#confirm-map').click();
  await page.locator('#questionnaire-rating-1').selectOption('3');
  await page.locator('#questionnaire-save-draft').click();
  await page.locator('#questionnaire-dialog').waitFor({state:'hidden'});
  await page.reload();
  await page.locator('#map-heading').filter({hasText:'Private questionnaire'}).waitFor();
  const saved=(await view(store,bob)).workspace;
  assert.equal(saved.maps.length,101);
  assert.equal(saved.participants.length,501);
  assert.equal(saved.maps.find(m=>m.questionnaire)?.questionnaire.status,'draft');
  assert.equal((await view(store,alice)).workspace.maps.length,100);

  const pending=page.waitForEvent('download');
  await page.locator('.account-controls>summary').click();
  await page.locator('#download-workspace').click();
  const download=await pending,buffer=await readFile(await download.path());
  await download.delete();
  assert.deepEqual(JSON.parse(buffer).maps,saved.maps);

  // A profile change can leave the old name in both maps' saved snapshots.
  // Renaming the starter must still stage just that map, never the private draft.
  const starter=saved.maps.find(m=>m.ownerId===bob.id&&!m.questionnaire);
  const draft=saved.maps.find(m=>m.ownerId===bob.id&&m.questionnaire);
  const saveOne=async(button,kind,id)=>{
    const pending=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='PUT');
    await page.locator(button).click();
    const response=await pending;
    assert.equal(response.status(),200);
    const {changes}=response.request().postDataJSON();
    assert.deepEqual(changes.map(c=>[c.kind,c.id]),[[kind,id]]);
    await page.locator('#storage-status').filter({hasText:'All changes saved'}).waitFor();
    return changes[0].value;
  };
  await page.locator('.account-controls>summary').click();
  await page.locator('#change-display-name').click();
  await page.locator('#display-name-value').fill('Bob Smith');
  await saveOne('#display-name-save','profile',bob.id);
  await page.locator('#display-name-dialog').waitFor({state:'hidden'});
  assert.match(await page.locator('#map-person').textContent(),/Bob Smith/);
  await page.locator('#map-select').selectOption(starter.id);
  assert.match(await page.locator('#map-person').textContent(),/Bob Smith/);
  await page.locator('#map-settings').click();
  await page.locator('#map-name-input').fill('Renamed starter');
  const renamed=await saveOne('#confirm-map','map',starter.id);
  assert.deepEqual(renamed,{...starter,name:'Renamed starter',revision:starter.revision+1});
  await page.locator('#presentation-outline').click();
  await page.locator('#map-settings').click();
  await page.locator('#confirm-map').click();
  assert.equal(await page.locator('#storage-status').getAttribute('data-state'),'saved');
  await page.locator('#map-settings').click();
  await page.locator('#map-visibility').selectOption('shared');
  const shared=await saveOne('#confirm-map','map',starter.id);
  assert.deepEqual(shared,{...renamed,visibility:'shared',revision:renamed.revision+1});
  assert.equal((await view(store,alice)).workspace.maps.find(m=>m.id===starter.id).person,'Bob Smith');
  await page.locator('#map-settings').click();
  await page.locator('#map-name-input').fill(starter.name);
  await page.locator('#map-visibility').selectOption('private');
  const restored=await saveOne('#confirm-map','map',starter.id);
  assert.deepEqual(restored,{...starter,revision:shared.revision+1});
  assert.deepEqual((await view(store,bob)).workspace.maps.find(m=>m.id===draft.id),draft);

  // Pad valid JSON with whitespace to exercise the exact byte boundary in both readers.
  const file={name:'library.json',mimeType:'application/json',buffer:Buffer.concat([buffer,Buffer.alloc(2_000_000-buffer.length,32)])};
  const oversized={...file,buffer:Buffer.concat([file.buffer,Buffer.from(' ')])};
  const portable=await browser.newPage();
  portable.on('pageerror',e=>errors.push(e.message));
  await openPortable(portable,'Harmonious-radial.html');
  for(const reader of [portable,page]){
    await reader.locator('#workspace-file').setInputFiles(oversized);
    await reader.locator('#workspace-message').filter({hasText:'2 MB'}).waitFor({state:'attached'});
  }
  await portable.locator('#workspace-file').setInputFiles(file);
  await portable.locator('#storage-status').filter({hasText:'Workspace file opened'}).waitFor();
  assert.equal(await portable.locator('#map-select option:not([value=""])').count(),101);

  // File mode supports renaming a person and a map in the same dialog.
  await portable.evaluate(id=>{location.hash='map='+id;},starter.id);
  await portable.locator('#map-heading').filter({hasText:starter.name}).waitFor();
  await portable.locator('#map-settings').click();
  await portable.locator('#map-person-input').fill('File participant');
  await portable.locator('#map-name-input').fill('File starter');
  await portable.locator('#confirm-map').click();
  const updated=portable.waitForEvent('download');
  await portable.locator('#download-workspace').click();
  const exported=await updated,workspace=JSON.parse(await readFile(await exported.path(),'utf8'));
  await exported.delete();
  assert.equal(workspace.participants.find(p=>p.id===bob.id).name,'File participant');
  assert.deepEqual(workspace.maps,saved.maps.map(m=>m.ownerId!==bob.id?m:{
    ...m,name:m.id===starter.id?'File starter':m.name,person:'File participant',revision:m.revision+1
  }));

  page.once('dialog',dialog=>dialog.accept());
  const imported=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='PUT');
  await page.locator('#workspace-file').setInputFiles(file);
  assert.equal((await imported).status(),200);
  const copies=(await view(store,bob)).workspace.maps.filter(m=>m.name.endsWith(' (imported)'));
  assert.equal(copies.length,101);
  assert(copies.every(m=>m.ownerId===bob.id&&m.visibility==='private'&&!m.questionnaire&&!saved.maps.some(source=>source.id===m.id)));
  assert.equal((await view(store,alice)).workspace.maps.length,100);
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
}
console.log('Large library browser checks passed for first access, questionnaire, reload, single-map saves, participant names, portable backup and private imports.');
