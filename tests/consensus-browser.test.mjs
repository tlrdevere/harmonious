import assert from 'node:assert/strict';
import {alice,bob,memoryStore,seedActor,edit} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';
import {startAccountComparison} from '../worker/account-api.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {LOCAL_VERSION,PILOT_VERSION,PILOT_ITEMS,RATING_LABELS} from '../dist/questionnaire-catalog.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const store=memoryStore();
const participant=name=>({name,id:crypto.randomUUID()});
const cleo=participant('Cleo'),devon=participant('Devon'),erin=participant('Erin'),frank=participant('Frank');
for(const actor of [alice,bob,cleo,devon,erin,frank])await seedActor(store,actor);

// Save privately first, then share just the maps a reader should be able to inspect.
async function answer(actor,name,ratings,{version=LOCAL_VERSION,visibility='shared',draft=false}={}){
  let map;
  await edit(store,actor,ws=>{
    map=ws.maps.find(m=>m.ownerId===actor.id&&!m.questionnaire)||
      createOwnedMap(ws,{ownerId:actor.id,name});
    map.name=name;
    map.visibility='private';
    startQuestionnaire(map,version);
    const answers={};
    ratings.forEach((rating,i)=>{
      if(rating!==null)answers[i+1]=typeof rating==='string'?{note:rating}:{rating};
    });
    if(draft)saveQuestionnaireDraft(map,answers);
    else submitQuestionnaire(map,answers);
    synchronizeIdeas(ws,map);
  });
  if(!draft&&visibility==='shared')await edit(store,actor,ws=>{
    ws.maps.find(m=>m.id===map.id).visibility='shared';
  });
  return map;
}
const mine=await answer(alice,'Neighborhood meetings',[4,5,3,'A note is not a rating']);
const first=await answer(bob,'Local voices',[4,5,3,5]);
const alternative=await answer(bob,'Another approach',[1,1,1,1]);
const sparse=await answer(cleo,'Town hall',[4,5,null,1]);
const adjacent=await answer(devon,'Written testimony',[4,4,3,5]);
// A separate questionnaire with exactly 90% pairwise alignment. The
// three differences occur outside the 12 core questions.
await answer(alice,'National issues',PILOT_ITEMS.map(()=>4),{version:PILOT_VERSION});
await answer(erin,'Another version',PILOT_ITEMS.map(item=>item.id<=27?4:5),{version:PILOT_VERSION});
const unreadable=await answer(frank,'Unshared result',[4,5,3,5],{visibility:'private'});
const personal=await answer(alice,'My private result',[4,5,3,5],{visibility:'private'});
const draft=await answer(alice,'My draft',[4,5,3,5],{draft:true});

// One respondent confirms understanding of the other's view. This neither
// supplies a missing rating nor converts adjacent ratings to exact matches.
const {comparisonThread}=await startAccountComparison(store,alice.id,{aMapId:mine.id,bMapId:adjacent.id});
const target={type:'node',mapId:adjacent.id,nodeId:adjacent.nodes.find(n=>n.questionnaireItem===2).id};
const privateWords='You prefer written comments with a deadline.';
let check;
await edit(store,alice,ws=>{
  check=makeDiscussion(ws,{kind:'interaction',comparisonId:comparisonThread.id,action:'request_explanation',target,
    body:privateWords,interaction:{mode:'inquiry',options:['understanding']}},alice.id);
  ws.discussions.push(check);
});
await edit(store,devon,ws=>{
  ws.discussions.push(makeDiscussion(ws,{kind:'interaction',comparisonId:comparisonThread.id,action:'respond',
    target:{type:'entry',entryId:check.id},body:'',interaction:{mode:'inquiry',options:['accurate']}},devon.id));
});

const {visit,env,errors,writes,browser}=await dialogueBrowser(store);
const people=[alice,bob,cleo,devon,erin,frank];
const fit=async box=>assert(await box.evaluate(d=>
  [document.documentElement,d,...d.querySelectorAll('table,fieldset')].every(el=>el.scrollWidth<=el.clientWidth+1)),
  'The group search must fit the screen.');
async function expanded(details){
  if(!await details.evaluate(d=>d.open))await details.locator(':scope > summary').click();
}
const memberSet=names=>names.slice().sort().join(', ');
const groups=async(results,...expected)=>{
  const labels=await results.locator('.consensus-group h3').allTextContents();
  const found=labels.map(label=>memberSet(people.filter(p=>label.includes(p.name)).map(p=>p.name)));
  assert.deepEqual(found.sort(),expected.map(group=>memberSet(group.map(p=>p.name))).sort(),JSON.stringify(labels));
};
const pair=(results,a,b)=>results.locator(
  'details.consensus-pair[data-a="'+a.id+'"][data-b="'+b.id+'"],'+
  'details.consensus-pair[data-a="'+b.id+'"][data-b="'+a.id+'"]'
);
async function search(width){
  const page=await visit(alice,width),phone=width===320;
  const requests=[];
  page.on('request',r=>{if(r.method()!=='GET')requests.push([r.method(),r.url()]);});
  const dialog=page.locator('#consensus-dialog'),results=dialog.locator('#consensus-results');
  const control=key=>dialog.locator('#consensus-'+key);
  const choose=async(key,value)=>{
    const select=control(key);
    if(await select.inputValue()!==value)await select.selectOption(value);
  };
  const member=actor=>control('people').locator('input[type="checkbox"][value="'+actor.id+'"]');
  const bobMap=control('people').locator('select[data-owner="'+bob.id+'"]');
  const run=async(...matches)=>{
    await control('run').click();
    await results.waitFor();
    await groups(results,...matches);
    await fit(dialog);
  };

  await page.goto(env.APP_ORIGIN+'/#library=comparisons&browse=list');
  const open=page.locator('#discovery-groups');
  await open.focus();await page.keyboard.press('Enter');
  await dialog.waitFor();
  assert(await dialog.evaluate(d=>d.contains(document.activeElement)));
  await choose('version',LOCAL_VERSION);
  assert.equal(await control('minimum').inputValue(),'2');
  assert.equal(await control('alignment').inputValue(),'exact');
  assert.equal(await control('mode').inputValue(),'inclusive');
  assert.equal(await control('threshold').inputValue(),'100');
  await expanded(control('people'));
  const markup=await dialog.innerHTML();
  for(const secret of [privateWords,'A note is not a rating','Another version','National issues',
    ...[unreadable,personal,draft].flatMap(m=>[m.id,m.name])]){
    assert(!markup.includes(secret),'Hidden, unrelated or private data must stay outside group search.');
  }
  for(const actor of [alice,cleo,devon])assert(await member(actor).isChecked());
  for(const actor of [erin,frank])assert.equal(await member(actor).count(),0);
  assert(!await member(bob).isChecked());
  assert.equal(await bobMap.inputValue(),'');
  if(!phone){
    // Refocusing a tab starts a background check. A click during that read
    // must wait, revalidate and keep the person's selections intact.
    const waiting=Promise.withResolvers();
    await page.route('**/api/workspace',async route=>{
      await waiting.promise;await route.fallback();
    },{times:1});
    const pending=page.waitForRequest('**/api/workspace');
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await pending;
    try{
      await control('run').click();
      assert(await dialog.isVisible());
      assert(await results.isHidden());
    }finally{waiting.resolve();}
    await results.waitFor();await groups(results,[alice,cleo]);
  }else await run([alice,cleo]);
  // The one overlap between these two groups is Alice. A and C align on
  // just two statements. Bob and Cleo have opposing Philosophy ratings.
  await expanded(control('people'));
  await bobMap.selectOption(first.id);
  assert(await member(bob).isChecked());
  assert.equal(await results.locator('.consensus-group').count(),0);
  await run([alice,bob],[alice,cleo]);
  const evidence=pair(results,alice,cleo);
  await expanded(evidence);
  await evidence.locator('ol').waitFor();
  const explanation=await evidence.innerText();
  assert.match(explanation,/100%/);
  assert.match(explanation,/2 of 2/);
  const third=evidence.locator('ol li').nth(2);
  assert.equal(await third.locator('button').count(),1);
  assert((await third.locator('button').innerText()).includes(RATING_LABELS[3]));
  assert.match(await third.locator('.group-unrated').innerText(),/Cleo.*no rating/i);
  assert(!explanation.includes('A note is not a rating'));
  await fit(dialog);
  await expanded(control('other-pairs'));
  const opposition=pair(results,bob,cleo);
  await expanded(opposition);
  assert.match(await opposition.innerText(),/opposing ratings/i);
  const understood=pair(results,alice,devon);
  assert.match(await understood.innerText(),/2 of 3/,'Confirmed understanding cannot count as agreement.');
  assert(!(await dialog.textContent()).includes(privateWords));

  if(!phone){
    await expanded(control('questions'));
    const required=control('questions').locator('input[value="3"]');
    await required.check();
    await run([alice,bob]);
    await expanded(control('questions'));await required.uncheck();

    await control('minimum').fill('3');
    await choose('frame','action');
    assert.equal(await control('minimum').inputValue(),'1');
    await run([alice,bob,cleo]);
    await choose('frame','all');
    assert.equal(await control('minimum').inputValue(),'3','Narrowing scope should not lower a later search’s minimum.');
    await control('minimum').fill('2');

    // Complete coverage excludes Alice’s note-only answer and Cleo’s
    // omission. Adjacent 4/5 ratings align only in direction mode.
    await choose('mode','exclusive');
    await run();
    await choose('alignment','direction');
    await run([bob,devon]);
    await expanded(control('people'));
    await bobMap.selectOption(alternative.id);
    await run();
    await choose('version',PILOT_VERSION);
    await choose('mode','exclusive');await choose('alignment','exact');
    await choose('depth','all');await choose('threshold','100');
    assert.equal(await member(bob).count(),0);
    await run();
    await choose('threshold','90');
    await run([alice,erin]);
    assert.match(await results.innerText(),/90%/);
    await choose('threshold','100');await choose('depth','core');
    await run([alice,erin]);
    await choose('topic','International affairs');
    await choose('frame','status');
    assert(await control('run').isDisabled(),'The chosen topic has no core Status Quo statement.');
    assert.equal(await results.locator('.consensus-group').count(),0);
    await choose('depth','all');
    await run();
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert(await open.evaluate(el=>document.activeElement===el),'Escape restores the invoking control.');
  assert.equal(await results.locator('.consensus-group').count(),0);
  await page.locator('#pods-mode').click();
  const pods=page.locator('#pod-groups');
  await pods.click();await dialog.waitFor();
  await choose('version',LOCAL_VERSION);
  await run([alice,cleo]);
  await results.getByRole('button',{name:/Choose a subset/}).click();
  assert(await member(alice).isChecked()&&await member(cleo).isChecked());
  assert(!await member(devon).isChecked());
  await member(cleo).uncheck();
  assert(await control('run').isDisabled(),'A single person cannot form a group.');
  await member(cleo).check();
  await run([alice,cleo]);
  if(phone){
    // Lose access while the results are open. A fresh read must remove
    // previously visible ratings, names and any stale group membership.
    await edit(store,cleo,ws=>{ws.maps.find(m=>m.id===sparse.id).visibility='private';});
    const fresh=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='GET');
    await control('refresh').click();await fresh;
    await member(cleo).waitFor({state:'detached'});
    const freshMarkup=await dialog.innerHTML();
    for(const value of [cleo.id,cleo.name,sparse.id,sparse.name])assert(!freshMarkup.includes(value));
    assert.equal(await results.locator('.consensus-group').count(),0);
  }
  await control('close').click();await dialog.waitFor({state:'hidden'});
  assert(await pods.evaluate(el=>document.activeElement===el));
  if(phone){
    // Inspect an actual answer from the chosen map. A second map by the
    // same person answers this item differently and must not be opened.
    await pods.tap();await dialog.waitFor();
    await choose('version',LOCAL_VERSION);
    await expanded(control('people'));await bobMap.selectOption(first.id);
    await run([alice,bob]);
    const matched=pair(results,alice,bob);
    await expanded(matched);
    await matched.locator('ol li').first().getByRole('button',{name:/Bob/}).tap();
    await dialog.waitFor({state:'hidden'});
    await page.locator('#outline-source').waitFor();
    const route=new URLSearchParams(new URL(page.url()).hash.slice(1));
    assert.equal(route.get('source'),first.id);
    assert.equal(route.get('node'),first.nodes.find(n=>n.questionnaireItem===1).id);
  }
  assert.deepEqual(requests,[],'Discovery and group search should issue only reads.');
  await page.close();
}
// A large library never silently selects just the first page. Distinct
// owners with the same name can be chosen across filters and pages.
async function largeLibrary(){
  for(let i=0;i<42;i++){
    const actor=participant(i<2?'Sam':i===2?'Sam (1)':'Reader '+String(i).padStart(2,'0'));
    await seedActor(store,actor);
    await answer(actor,'Public meeting '+i,[4,5,3,5]);
  }
  const page=await visit(alice,320);
  await page.goto(env.APP_ORIGIN+'/#library=comparisons&browse=list');
  await page.locator('#discovery-groups').click();
  const box=page.locator('#consensus-people'),run=page.locator('#consensus-run');
  await expanded(box);
  assert(await run.isDisabled());
  assert.equal(await box.locator('input:checked').count(),0);
  await box.getByRole('button',{name:'Next'}).click();
  const sams=box.locator('.group-person').filter({hasText:'Sam'});
  assert.equal(await sams.count(),3);
  assert.equal(new Set(await sams.locator('.group-check').allTextContents()).size,3);
  await sams.first().getByRole('checkbox').check();
  const filter=page.locator('#consensus-filter');
  await filter.fill('Public meeting 23');
  await box.getByRole('checkbox').check();
  await run.click();
  const results=page.locator('#consensus-results');
  await results.waitFor();
  assert.equal(await results.locator('h3').count(),1);
  assert.match(await results.locator('h3').innerText(),/Reader 23/);
  await fit(page.locator('#consensus-dialog'));
  await box.getByRole('button',{name:'Clear selection'}).click();
  await filter.fill('');
  assert.equal(await box.locator('input:checked').count(),0);
  assert(await run.isDisabled());
  await page.close();
}
try{
  await search(1300);
  await search(320);
  await largeLibrary();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log('Consensus passed for scope, versions, thresholds, exact and directional matches, pair evidence, map selection, access withdrawal, keyboard return and phone layout.');
}catch(error){
  for(const context of browser.contexts())for(const page of context.pages()){
    console.error(page.url(),(await page.locator('body').innerText()).slice(-2400));
  }
  console.error(errors);
  throw error;
}finally{await browser.close();}
