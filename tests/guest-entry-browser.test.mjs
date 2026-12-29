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
import {memoryStore} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';

const {visit,browser,env,errors,writes}=await dialogueBrowser(memoryStore());
const note='GuestQuestionnaireNote987';

async function guestEntry(width){
  const page=await visit(null,width);
  const id=name=>page.locator('#'+name);
  const intro=id('home-questionnaire'),form=id('questionnaire-dialog'),back=id('questionnaire-dismiss');
  const exit=id('guest-exit-dialog'),resume=id('map-questionnaire');
  const action=name=>exit.getByRole('button',{name,exact:true});
  const rating=id('questionnaire-rating-1'),priority=id('questionnaire-important-1'),text=id('questionnaire-note-1');
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.origin!==env.APP_ORIGIN||request.method()!=='GET'||request.url().includes(note)||
      (url.pathname.startsWith('/api/')&&url.pathname!=='/api/session'))errors.push('Unexpected guest request');
  });
  await page.goto(env.APP_ORIGIN+'/');
  await intro.waitFor();
  const storage=()=>page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie]));
  const before=await storage(),homeState=await page.evaluate(()=>JSON.stringify(history.state));
  let intakeState;
  async function checkPrivacy(){
    assert.equal(page.url(),env.APP_ORIGIN+'/');
    assert.equal(await storage(),before);
    // Back navigation can finish asynchronously. Form edits must never change
    // the history marker and leaving the form must restore the original state.
    const expected=await rating.isVisible()?intakeState:homeState;
    await page.waitForFunction(state=>JSON.stringify(history.state)===state,expected);
  }
  async function checkHome(){
    await page.locator('#home-questionnaire:focus').waitFor();
    assert(await form.isHidden()&&await exit.isHidden()&&await id('editor-main').isHidden());
    await checkPrivacy();
  }
  async function pauseAndResume(){
    await action('Pause in this tab').click();
    await form.waitFor({state:'hidden'});
    await page.locator('#map-questionnaire:focus').waitFor();
    assert.equal(await resume.innerText(),'Resume questionnaire');
    await checkPrivacy();
    assert(await resume.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    }),'Resume should stay in view after the browser restores its scroll position');
    await resume.click();
    assert.equal(await back.innerText(),'Back to home');
    assert(await priority.isChecked());
    await checkPrivacy();
  }
  async function start(){
    await intro.click();
    await id('chooser-guest').click();
    await rating.waitFor();
    intakeState=await page.evaluate(()=>JSON.stringify(history.state));
    assert.equal((await back.innerText()).trim(),'Back to home');
    assert(await form.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return el.matches('dialog:modal')&&Math.abs(box.width-innerWidth)<=1&&
        Math.abs(box.height-innerHeight)<=1&&el.scrollWidth<=el.clientWidth+1;
    }),'Guest intake should cover the editor and fit the viewport');
    assert.equal(await id('questionnaire-heading').innerText(),'Worldview questionnaire');
    const copy=await form.innerText();
    assert.match(copy,/guest/i);
    assert.match(copy,/reload|refresh/i);
    assert.match(copy,/clos(?:e|ing)/i);
    assert.equal(await rating.inputValue(),'');
    assert.equal(await text.inputValue(),'');
    assert(!await priority.isChecked());
  }

  // Exiting an untouched questionnaire goes home via any of the three controls.
  await start();
  assert(await id('questionnaire-statement-1').evaluate(el=>{
    const box=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  }),'The first statement is visible without scrolling');
  await back.click();
  await checkHome();
  await start();
  await page.keyboard.press('Escape');
  await checkHome();
  await start();
  await page.goBack();
  await checkHome();
  // Forward may visit a retired history entry. It must not revive the form
  // or make the visitor press Back twice on the next visit.
  await page.goForward();
  await intro.waitFor();
  await start();
  await page.goBack();
  await checkHome();

  // Priority is tab-only and does not count as a rating. It still needs protecting.
  await start();
  await priority.check();
  await page.keyboard.press('Escape');
  await exit.waitFor();
  assert(await exit.evaluate(el=>el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await exit.waitFor({state:'hidden'});
  assert(await priority.isChecked());
  await back.click();
  await pauseAndResume();
  assert.equal(await rating.inputValue(),'');
  await back.click();
  await action('Discard and go home').click();
  await checkHome();

  // Back must protect even a note alone. Continuing should leave it editable.
  await start();
  await form.locator('fieldset').filter({has:rating}).locator('summary').click();
  await text.fill(note);
  await page.goBack();
  await action('Keep answering').click();
  assert.equal(await text.inputValue(),note);
  await checkPrivacy();
  await priority.check();
  await rating.selectOption('4');
  await page.goBack();
  await pauseAndResume();
  assert.equal(await rating.inputValue(),'4');
  assert.equal(await text.inputValue(),note);

  // A resumed draft still contains work even if no more fields were changed.
  if(width<700){
    await page.setViewportSize({width:320,height:568});
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    assert(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Large text should fit the intake screen');
    await back.click();
    await pauseAndResume();
  }
  await back.click();
  await exit.waitFor();
  assert(await exit.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Exit choices should fit on a narrow phone');
  await action('Discard and go home').click();
  await checkHome();
  if(width<700){
    await page.evaluate(()=>document.documentElement.style.fontSize='');
    await page.setViewportSize({width,height:760});
  }

  // Closing results should reveal the completed map instead of leaving the tool.
  await start();
  await rating.selectOption('2');
  await id('questionnaire-submit').click();
  await id('questionnaire-view-map').waitFor();
  await back.click();
  await form.waitFor({state:'hidden'});
  await id('guest-save').waitFor();
  assert(await id('editor-main').isVisible());
  assert(await intro.isHidden());
  await checkPrivacy();
  await page.close();
}
try{
  for(const width of [390,1366])await guestEntry(width);
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log('Guest entry, Back, Escape, discard and pause/resume passed on phone and desktop.');
}finally{await browser.close();}
