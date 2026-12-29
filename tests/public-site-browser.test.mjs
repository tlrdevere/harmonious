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
import {alice,memoryStore,seedActor} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';

const store=memoryStore();
await seedActor(store,alice);
const {revision}=await store.snapshot();
const {visit,browser,env,errors,writes}=await dialogueBrowser(store);
const origin=env.APP_ORIGIN,unexpected=[];
async function open(actor,width){
  const page=await visit(actor,width);
  page.context().on('request',request=>{
    const url=new URL(request.url());
    if(url.origin!==origin||request.method()!=='GET'||
       (!actor&&url.pathname.startsWith('/api/')&&url.pathname!=='/api/session'))
      unexpected.push([request.method(),url.origin,url.pathname]);
  });
  await page.goto(origin+'/');
  return page;
}
async function publicPage(page){
  const home=page.getByRole('link',{name:'Harmonious home',exact:true});
  assert.equal(await home.getAttribute('href'),'/');
  assert.equal((await home.innerText()).trim(),'Harmonious');
  assert(await home.locator('img').isVisible());
  const license=page.getByRole('link',{name:'Project license',exact:true});
  await license.waitFor();
  assert.equal(await license.getAttribute('href'),'https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md');
  assert(await license.evaluate(a=>a.target==='_blank'&&a.relList.contains('noopener')&&a.relList.contains('noreferrer')));
  const icon=page.locator('link[rel="icon"]');
  assert.equal(await icon.getAttribute('href'),'/harmonious-180.png');
  assert(await icon.evaluate(async link=>{
    const logo=new Image();logo.src=link.href;await logo.decode();
    return logo.naturalWidth===180&&logo.naturalHeight===180;
  }));
  // Inspect the social link without following it or loading a third-party embed.
  const link=page.locator('.site-footer a[href="https://projectharmonious.substack.com/"]');
  await link.waitFor();
  assert.equal(await link.getAttribute('target'),'_blank');
  assert(await link.evaluate(a=>a.relList.contains('noopener')&&a.relList.contains('noreferrer')));
  await page.evaluate(()=>document.fonts.ready);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Public page fits the viewport');
}
try{
  for(const width of [320,768,1366]){
    const page=await open(null,width);
    const start=page.locator('#home-questionnaire'),back=page.locator('#home-back');
    await start.waitFor();
    assert.equal((await start.innerText()).trim(),'Get started');
    assert.equal(await page.locator('#home-blank').count(),0);
    for(const selector of ['.home-brand img','#home-intro .home-logo']){
      const image=page.locator(selector);
      await image.waitFor();
      await image.evaluate(el=>el.decode());
    }
    await publicPage(page);
    await page.locator('#home-how').click();
    await page.locator('#home-guide').waitFor();
    await publicPage(page);
    await page.locator('a.home-brand img').click();
    await start.waitFor();
    await page.locator('#home-how').click();
    await back.click();

    const register=page.locator('#home-register');
    await register.waitFor();
    assert.equal((await register.innerText()).trim(),'Register');
    assert(await register.evaluate(el=>{
      const signIn=document.getElementById('home-signin');
      const a=signIn.getBoundingClientRect(),b=el.getBoundingClientRect();
      const aligned=['#home-how','#home-nav a'].every(selector=>{
        const link=document.querySelector(selector).getBoundingClientRect();
        return Math.abs(link.top+link.height/2-(a.top+a.height/2))<=1;
      });
      return aligned&&Math.abs(b.left+b.width/2-(a.left+a.width/2))<=1&&
        b.top>=a.bottom&&b.top-a.bottom<=2&&b.height>=24&&
        b.bottom<=el.closest('header').getBoundingClientRect().bottom&&
        getComputedStyle(el).textDecorationLine.includes('underline')&&
        parseFloat(getComputedStyle(el).fontSize)<=12;
    }),'Sign in aligns with both navigation links and Register sits directly below it');
    await register.press('Enter');
    await page.locator('#account-name').waitFor();
    assert.equal(await page.locator('#account-intent-signup').getAttribute('aria-pressed'),'true');
    await publicPage(page);
    await page.locator('#account-name').fill('Fictional visitor');
    await page.locator('#account-email').fill('visitor@example.test');
    await back.click();
    assert(await register.evaluate(el=>el===document.activeElement));
    await page.locator('#home-signin').click();
    await page.locator('#account-email').waitFor();
    assert.equal(await page.locator('#account-intent-signin').getAttribute('aria-pressed'),'true');
    assert(await page.locator('#account-name').isHidden());
    assert.equal(await page.locator('#account-email').inputValue(),'');
    await publicPage(page);
    await page.locator('a.home-brand').press('Enter');
    await start.waitFor();

    await page.locator('#home-nav').getByRole('link',{name:'About',exact:true}).click();
    await page.waitForURL(origin+'/about');
    assert.equal(await page.locator('h1').innerText(),'About Harmonious');
    const about=await page.locator('body').innerText();
    assert.match(about,/not-for-profit/i);
    assert.match(about,/not yet incorporated/i);
    await publicPage(page);
    await page.locator('a.home-brand').click();
    await page.waitForURL(origin+'/');
    await start.waitFor();
    // After leaving the questionnaire, browser Back should reach the actual
    // previous page. An extra guest entry must not trap the visitor on Home.
    const homeState=await page.evaluate(()=>JSON.stringify(history.state));
    if(width===320){
      await start.press('Enter');
      await page.locator('#chooser-guest').press('Enter');
      await page.goBack();
      await page.locator('#home-questionnaire:focus').waitFor();
      await page.goForward();
      await start.waitFor();
    }
    await start.press('Enter');
    await page.locator('#chooser-guest').press('Enter');
    await page.locator('#questionnaire-dismiss').click();
    await page.locator('#home-questionnaire:focus').waitFor();
    await page.waitForFunction(state=>JSON.stringify(history.state)===state,homeState);
    await page.goBack();
    await page.waitForURL(origin+'/about');
    assert.equal(await page.locator('h1').innerText(),'About Harmonious');
    await page.close();

    const member=await open(alice,width);
    await member.locator('#library-workspace').waitFor();
    assert.equal(await member.locator('.site-footer:visible').count(),0);
    await member.close();
  }
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(writes,[]);
  assert.equal((await store.snapshot()).revision,revision);
  assert.deepEqual(errors,[]);
  console.log('Public pages, registration, About, footer and signed-in separation passed on phone, tablet and desktop.');
}finally{await browser.close();}
