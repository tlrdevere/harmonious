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
For previously released MIT material, see LICENSES/MIT.txt.
*/
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {cloudflareBundle} from '../scripts/build-cloudflare.mjs';
import {createPractice,memberships} from '../scripts/fictional-spaces/memberships.mjs';
import {members as civic} from '../scripts/fictional-spaces/civic-forum.mjs';
import {members as oak} from '../scripts/fictional-spaces/oak-street.mjs';

// Distinct maps and one actual identifier across memberships, even if
// display names coincide. A single-space member cannot move by position.
const practice=createPractice(),[forum,street]=practice.worlds;
const sam=forum.actors[0].id;
assert.equal(sam,street.actors[0].id);
assert.deepEqual(memberships(practice.worlds,sam),[{world:0,index:0},{world:1,index:0}]);
assert.deepEqual(memberships(practice.worlds,crypto.randomUUID()),[]);
const ids=new Set(forum.snapshot.records.filter(row=>row.kind==='map').map(row=>row.id));
assert.equal(ids.size,25);
assert(!street.snapshot.records.some(row=>row.kind==='map'&&ids.has(row.id)));
for(const [world,space] of practice.worlds.entries()){
  assert.equal(space.actors.length,25);
  for(const [index,actor] of space.actors.entries()){
    if(index>0)assert.deepEqual(memberships(practice.worlds,actor.id),[{world,index}]);
  }
}
const origin='https://harmonious.example.test';
const worker=(await import('data:text/javascript;base64,'+Buffer.from(await cloudflareBundle()).toString('base64'))).default;
const worlds=[{name:'Civic Forum',people:civic},{name:'Oak Street',people:oak}];
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({channel:process.env.HARMONIOUS_BROWSER||'chromium'});
try{
  for(const width of [390,1280]){
    // Leave an existing account's presentation preference and a dummy session
    // cookie on the same origin. Intercept everything before the first visit.
    const phone=width<600,preference=phone?'canvas':'outline';
    const page=await browser.newPage({
      viewport:{width,height:850},isMobile:phone,hasTouch:phone,reducedMotion:'reduce',
      serviceWorkers:'block',storageState:{cookies:[],origins:[{origin,localStorage:[
        {name:'harmonious-presentation',value:preference}
      ]}]}
    });
    page.setDefaultTimeout(15000);
    await page.context().addCookies([{name:'__Host-harmonious-access',value:'fictional',url:origin+'/',httpOnly:true,secure:true}]);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,160));});
    await page.context().route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin||url.pathname.startsWith('/api/')||url.pathname==='/beta-boot.mjs'||request.method()!=='GET'){
        errors.push('Unexpected practice request '+url.pathname);
        return route.abort();
      }
      const response=await worker.fetch(new Request(url),{});
      if(!response.ok)errors.push('Missing practice asset '+url.pathname);
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });

    const first=await page.goto(origin+'/practice');
    assert.equal(first.status(),200);
    const policies=[first.headers()['content-security-policy'],...await page.locator('meta[http-equiv="Content-Security-Policy" i]').evaluateAll(list=>list.map(m=>m.content))];
    for(const directive of ['connect-src','form-action']){
      assert(policies.some(policy=>policy?.split(';').some(rule=>rule.trim()===directive+" 'none'")),directive+' must block network access');
    }

    const member=page.locator('#demo-person'),picker=page.locator('#demo-space');
    const checkPreference=async()=>assert.equal(await page.evaluate(()=>localStorage.getItem('harmonious-presentation')),preference);
    const ready=async (space,person=0)=>{
      const {name,people}=worlds[space],roster=['Sam Rivera',...people.map(p=>p.name)];
      await page.locator('#account-display').filter({hasText:roster[person]}).waitFor({state:'attached'});
      await page.locator('#demo-person option').filter({hasText:people[0].name}).waitFor({state:'attached'});
      await page.locator('#library-workspace article[data-map]').first().waitFor();
      const label=page.locator('#library-workspace article[data-map] .library-visibility').first();
      assert.equal(await label.innerText(),'Shared with '+name);
      assert.equal(await member.inputValue(),String(person));
      assert.deepEqual(await member.locator('option').allTextContents(),roster);
      assert.equal(await picker.inputValue(),String(space));
      assert.equal(await picker.isDisabled(),person!==0);
      assert.equal(await picker.locator('option').count(),person===0?2:1);
      assert((await picker.locator('option:checked').textContent()).includes(name));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await checkPreference();
    };
    const changeSpace=async space=>{
      await picker.selectOption(String(space));
      await ready(space);
    };
    const activity=async (space,read,mark=false)=>{
      await page.locator('#activity-open').click();
      const list=page.locator('#activity-dialog[open][aria-busy=false] #activity-list');
      const group=list.locator('details').filter({hasText:worlds[space].people[0].name}).first();
      await group.locator('summary').waitFor();
      assert(!(await list.textContent()).includes(worlds[1-space].people[0].name));
      if(!await group.evaluate(el=>el.open))await group.locator('summary').click();
      const toggle=name=>group.getByRole('button',{name,exact:true}).first();
      await toggle(read?'Mark unread':'Mark read').waitFor();
      if(mark){
        await toggle('Mark read').click();
        await toggle('Mark unread').waitFor();
      }
      await page.keyboard.press('Escape');
      await page.locator('#activity-dialog').waitFor({state:'hidden'});
    };

    await ready(0);
    const menu=page.locator('.account-menu > summary');
    if(await menu.isVisible())await menu.click();
    for(const selector of ['#account-access','#account-signout','#signout-others'])
      assert(!(await page.locator(selector).isVisible()),selector+' must be unavailable during practice');
    await page.keyboard.press('Escape');

    await activity(0,false,true);
    await changeSpace(1);
    await activity(1,false,true);
    for(const space of [0,1]){
      await changeSpace(space);
      await member.selectOption('1');
      await ready(space,1);
      await page.locator('#demo-return').click();
      await ready(space);
      await activity(space,true);
    }

    // Exercise a real presentation change, including its persistence path.
    await page.getByRole('button',{name:'Open map',exact:true}).first().click();
    for(const layout of ['canvas','outline','canvas']){
      await page.locator('#presentation-'+layout).click();
      await page.locator('body[data-presentation='+layout+']').waitFor();
      await checkPreference();
    }
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#demo-reset').click();
    await ready(0);
    await activity(0,false,true);
    await changeSpace(1);
    await activity(1,false);
    await page.reload();
    await ready(0);
    await activity(0,false);
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();}
console.log('Hosted practice passed on phone and desktop with isolated rosters, Activity, account controls, preferences and resets.');
