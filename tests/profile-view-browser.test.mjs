import assert from 'node:assert/strict';
import {alice,bob,edit,memoryStore,seedActor} from './accounts.test.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';

// An owner heading is a projection of matching shared maps. Same-name
// participants stay distinct and a person with no visible map never appears.
const store=memoryStore();
const namesake={id:crypto.randomUUID(),name:bob.name},other={id:crypto.randomUUID(),name:'Ada'};
const privateOwner={id:crypto.randomUUID(),name:'Hidden owner'};
for(const actor of [alice,bob,namesake,other,privateOwner])await seedActor(store,actor);
let trails,parks;
await edit(store,bob,ws=>{
  const map=ws.maps.find(m=>m.ownerId===bob.id);
  trails=map.id;map.name='Paths to school';map.visibility='shared';
  const park=createOwnedMap(ws,{ownerId:bob.id,name:'Neighborhood parks'});
  parks=park.id;park.visibility='shared';
  createOwnedMap(ws,{ownerId:bob.id,name:'Private planning notes'}).visibility='private';
});
for(const [actor,title] of [[other,'Public spaces'],[namesake,'Family activities']]){
  await edit(store,actor,ws=>{
    const map=ws.maps.find(m=>m.ownerId===actor.id);
    map.name=title;map.visibility='shared';
  });
}
const {browser,visit,writes,errors,env}=await dialogueBrowser(store);
const focused=async target=>assert(await target.evaluate(el=>el===document.activeElement));
try{
  for(const width of [1280,320]){
    const page=await visit(alice,width);
    await page.clock.install();
    const list=page.locator('#library-results'),search=page.locator('#library-search');
    const order=list.getByRole('combobox',{name:'List by'});
    const owners=list.locator('.profile-map-group');
    const trailCard=list.locator('[data-map="'+trails+'"]');
    const open=trailCard.getByRole('button',{name:'View map',exact:true});
    const compare=trailCard.getByRole('button',{name:'Compare with my map'});
    const fit=async()=>assert(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '#library-results, .profile-map-group, .profile-map-group .library-card')].every(el=>el.scrollWidth<=el.clientWidth+1)));
    await page.goto(env.APP_ORIGIN+'/#library=comparisons&browse=list');
    await order.waitFor();
    assert.equal(await order.inputValue(),'title');
    assert.deepEqual(await list.locator('.library-card h2').allTextContents(),
      ['Family activities','Neighborhood parks','Paths to school','Public spaces']);
    await order.focus();await order.press('ArrowDown');
    await owners.first().waitFor();
    await focused(order);
    assert.equal(await owners.first().evaluate(el=>getComputedStyle(el).display),'grid');
    assert.deepEqual(await owners.locator('h2').allTextContents(),['Ada','Bob','Bob']);
    assert.equal(await owners.filter({has:page.getByText('2 shared maps')}).count(),1);
    assert.equal(await owners.filter({has:page.getByText('2 shared maps')}).locator('[data-map="'+parks+'"]').count(),1);
    assert.doesNotMatch(await list.innerText(),/Hidden owner|Private planning notes/);
    assert(!page.url().includes('Bob'));
    await fit();
    if(process.env.HARMONIOUS_PROFILE_REVIEW)await page.screenshot({path:process.env.HARMONIOUS_PROFILE_REVIEW+'/owners-'+width+'.png'});

    await search.fill('Path');
    assert.equal(await owners.count(),1);
    assert.match(await owners.innerText(),/1 matching map/);
    assert.doesNotMatch(await owners.innerText(),/Neighborhood parks/);
    await search.fill('Bob');
    assert.equal(await owners.count(),2);
    assert.equal(await list.locator('.library-card').count(),3);
    await open.click();await page.locator('#library-back-source').click();
    await order.waitFor();await focused(open);
    assert.equal(await order.inputValue(),'owner');
    assert.equal(await search.inputValue(),'Bob');
    await compare.click();
    await page.locator('#cancel-comparison-setup').click();await order.waitFor();
    assert.equal(await order.inputValue(),'owner');await focused(compare);
    await list.locator('#discovery-compass').click();
    await list.locator('#discovery-list').click();
    assert.equal(await order.inputValue(),'owner');
    await fit();

    // A scheduled refresh retains focus, updates profile labels and removes
    // the card that was just made private, including its count.
    await open.focus();
    await edit(store,bob,ws=>{ws.maps.find(m=>m.id===parks).visibility='private';});
    const renamed='Bob <West> & '+ 'Longname'.repeat(4);
    await edit(store,namesake,ws=>{ws.participants.find(p=>p.id===namesake.id).name=renamed;});
    await page.clock.fastForward(31000);
    await list.locator('[data-map="'+parks+'"]').waitFor({state:'detached'});
    await focused(open);
    assert.equal(await owners.getByText('1 matching map').count(),2);
    assert.deepEqual(await owners.locator('h2').allTextContents(),['Bob',renamed]);
    assert.equal(await owners.getByText('By '+renamed,{exact:true}).count(),1);
    await fit();
    await search.fill('Hidden owner');
    assert.equal(await owners.count(),0);
    assert.equal(await page.locator('#library-result-status').innerText(),'No matches');
    await search.fill('');
    // Switch repeatedly and move on before the fresh projection arrives.
    let release;
    const pending=new Promise(resolve=>{release=resolve;});
    await page.route('**/api/workspace',async route=>{await pending;await route.fallback();},{times:1});
    await order.press('ArrowUp');await order.press('ArrowDown');await order.press('ArrowUp');
    await open.focus();release();
    await owners.first().waitFor({state:'detached'});
    await focused(open);
    assert.doesNotMatch(await page.locator('#workspace-message').innerText(),/Could not check access/);
    assert.doesNotMatch(await list.innerText(),/Neighborhood parks/);
    await page.close();
    await edit(store,bob,ws=>{ws.maps.find(m=>m.id===parks).visibility='shared';});
    await edit(store,namesake,ws=>{ws.participants.find(p=>p.id===namesake.id).name=bob.name;});
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log('Owner grouping, name collisions, access changes, search, comparison return and keyboard focus passed on desktop and phone.');
}finally{await browser.close();}
