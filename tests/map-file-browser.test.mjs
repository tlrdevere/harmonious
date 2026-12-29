/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
*/
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {alice,bob,memoryStore,seedActor,view} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {startQuestionnaire,submitQuestionnaire,questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';
import {exportMapFile,importMapFile} from '../dist/map-file.mjs';

const store=memoryStore();
await seedActor(store,alice);
await seedActor(store,bob);
const seed=createOwnedMap({participants:[],maps:[],ideas:[]},{name:'Night routes',personName:'Original visitor'});
submitQuestionnaire(startQuestionnaire(seed),{4:{rating:4,note:'Check the cost.'},5:{rating:3},6:{rating:5},9:{rating:2}});
const answer=seed.nodes.find(n=>n.questionnaireItem===4);
const {node,relation}=createChildStatement(seed.nodes,answer.id,'own-node',{reasonId:'edge'});
node.title='I need a route that runs after my shift';
seed.nodes.push(node);
seed.relations.push(relation);
const json=exportMapFile(seed,seed.ownerId);
const upload=value=>({name:'harmonious-map.json',mimeType:'application/json',buffer:Buffer.from(value)});
const {browser,visit,env,errors,writes}=await dialogueBrowser(store);

async function download(page){
  const confirm=page.locator('#map-file-confirm');
  await confirm.waitFor();
  assert.match(await page.locator('.map-file-dialog').innerText(),/notes/);
  const [file]=await Promise.all([page.waitForEvent('download'),confirm.click()]);
  assert.equal(file.suggestedFilename(),'harmonious-map.json');
  const content=await readFile(await file.path(),'utf8');
  const {map,summary}=importMapFile(content);
  const score=value=>scoreQuestionnaire(questionnaireAnswers(value),value.questionnaire.version);
  assert(score(map).plottable);
  assert.deepEqual(score(map),score(seed));
  const extra=map.nodes.find(n=>n.title===node.title),original=map.nodes.find(n=>n.questionnaireItem===4);
  assert(extra&&!Object.hasOwn(extra,'questionnaireItem'));
  assert.equal(original.details,'Check the cost.');
  assert.equal(extra.parent,original.id);
  assert.equal(summary.links,1);
  assert(!content.includes(alice.id)&&!content.includes(seed.id));
  await page.locator('.map-file-dialog').waitFor({state:'detached'});
  return content;
}

async function preview(page){
  const dialog=page.locator('.map-file-dialog');
  await dialog.locator('.map-file-preview').waitFor();
  const copy=await dialog.innerText();
  for(const label of ['Night routes','4 answers','1 independent node','1 connection'])assert(copy.includes(label));
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.matches('dialog:modal')));
}

try{
  // Start from a guest file on a phone. A cancelled or malformed file
  // must leave the chooser and its original questionnaire intact.
  const guest=await visit(null,360),unexpected=[];
  guest.on('request',r=>{
    if(r.method()!=='GET'||(r.url().includes('/api/')&&!r.url().endsWith('/api/session')))unexpected.push('unexpected guest request');
  });
  await guest.goto(env.APP_ORIGIN+'/');
  await guest.locator('#home-questionnaire').click();
  await guest.locator('#chooser-import').click();
  const choose=guest.locator('#map-file-input');
  await choose.setInputFiles(upload(json));
  await preview(guest);
  await guest.keyboard.press('Escape');
  await guest.locator('.map-file-dialog').waitFor({state:'detached'});
  await guest.locator('#chooser-import').click();
  const invalid=JSON.parse(json);
  invalid.links[0].from='n999';
  await choose.setInputFiles(upload(JSON.stringify(invalid)));
  await guest.locator('.map-file-status').getByText(/missing node/).waitFor();
  assert(await guest.locator('#map-file-confirm').isDisabled());
  await choose.setInputFiles(upload(json));
  await preview(guest);
  await guest.locator('#map-file-confirm').click();
  await guest.getByRole('button',{name:'Expand all',exact:true}).click();
  await guest.locator('#outline-map').getByText(node.title,{exact:true}).first().waitFor();
  await guest.locator('#guest-export-button').click();
  await guest.locator('#guest-map-file').click();
  const content=await download(guest);
  await guest.locator('#guest-export-close').click();
  assert.deepEqual(unexpected,[]);
  assert.equal(writes.length,0);
  assert(!await guest.evaluate(()=>JSON.stringify([location.href,localStorage,sessionStorage,history.state]).includes('Night routes')));
  await guest.close();

  const page=await visit(alice,1366);
  const goLibrary=()=>page.goto(env.APP_ORIGIN+'/#library=maps&layout=canvas');
  await goLibrary();
  const importButton=page.getByRole('button',{name:'Import map file',exact:true});
  await importButton.click();
  const before=await store.snapshot();
  await page.locator('#map-file-input').setInputFiles(upload(content));
  await preview(page);
  assert.match(await page.locator('.map-file-status').innerText(),/private map for Alice/);
  await page.locator('.map-file-cancel').click();
  await page.locator('.map-file-dialog').waitFor({state:'detached'});
  assert.deepEqual(await store.snapshot(),before);
  // The original account-menu importer recognizes the new format too.
  await page.locator('#workspace-file').setInputFiles(upload(content));
  await preview(page);
  assert.deepEqual(await store.snapshot(),before);
  await page.locator('#map-file-confirm').click();
  await page.locator('#all').click();
  await page.locator('#cards').getByText(node.title,{exact:true}).first().waitFor();
  const copies=async()=> (await view(store,alice)).workspace.maps.filter(m=>m.name===seed.name);
  const [saved]=await copies();
  assert.equal(saved.visibility,'private');
  assert.equal(saved.ownerId,alice.id);
  assert.equal((await copies()).length,1);
  assert(!(await view(store,bob)).workspace.maps.some(m=>m.id===saved.id));
  await page.reload();
  await page.locator('#all').click();
  await page.locator('#cards').getByText(node.title,{exact:true}).first().waitFor();
  await goLibrary();
  const card=page.locator('.library-card').filter({hasText:seed.name});
  await card.getByRole('button',{name:'Export map file',exact:true}).click();
  await download(page);
  assert.equal((await copies()).length,1);
  assert.deepEqual(errors,[]);
  console.log('Guest and account map files, preview, cancel, private save, Canvas, Outline and re-export passed.');
}finally{await browser.close();}
