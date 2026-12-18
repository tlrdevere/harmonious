import assert from 'node:assert/strict';
import {memoryStore} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';

const {visit,browser,env,errors,writes}=await dialogueBrowser(memoryStore());
const unexpected=[];
async function home(width){
  const page=await visit(null,width);
  page.on('request',req=>{
    const url=new URL(req.url());
    if(req.method()!=='GET'||url.origin!==env.APP_ORIGIN||
      (url.pathname.startsWith('/api/')&&url.pathname!=='/api/session'))unexpected.push(url.pathname);
  });
  await page.clock.install();
  await page.goto(env.APP_ORIGIN+'/');
  await page.locator('#home-how').waitFor();
  return page;
}
const active=page=>page.evaluate(()=>document.activeElement.id);
const step=async(page,n)=>{
  const story=page.locator('#home-story[open]');
  await story.getByRole('heading',{name:'Step '+n+' of 5.'}).waitFor();
  assert.equal(await story.locator('section:visible').count(),1);
  assert.equal(await story.locator('.story-lit').count(),n);
  assert(await story.evaluate(d=>d.matches(':modal')&&d.scrollWidth<=d.clientWidth+1));
};

try{
  // Reduced motion opens on a still frame. Manual navigation and reading
  // continue to work without a timer, including over a second native dialog.
  const phone=await home(320);
  await phone.setViewportSize({width:320,height:568});
  await phone.locator('#home-questionnaire').click();
  const chooser=phone.locator('#questionnaire-chooser[open]');
  await chooser.locator('#chooser-example').press('Enter');
  const story=phone.locator('#home-story[open]');
  await step(phone,1);
  await phone.clock.fastForward(15000);
  await step(phone,1);
  assert.equal(await story.locator('.story-play').innerText(),'Play');
  assert.equal(await story.evaluate(el=>el.getAnimations({subtree:true}).length),0);
  for(let n=2;n<=5;n++){
    await story.locator('.story-next').click();
    await step(phone,n);
  }
  await story.getByRole('button',{name:'Previous'}).click();
  await step(phone,4);
  await phone.keyboard.press('Escape');
  await story.waitFor({state:'detached'});
  assert.equal(await active(phone),'chooser-example');
  assert(await chooser.evaluate(d=>d.matches(':modal')));
  await phone.keyboard.press('Escape');
  await chooser.waitFor({state:'detached'});
  assert.equal(await active(phone),'home-questionnaire');
  await phone.close();

  const page=await home(1280);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('#home-how').click();
  await page.locator('#home-example').press('Enter');
  const example=page.locator('#home-story[open]');
  const control=name=>example.getByRole('button',{name,exact:true});
  await step(page,1);
  await page.clock.fastForward(7100);
  await step(page,2);
  await control('Pause').click();
  await page.clock.fastForward(15000);
  await step(page,2);
  await control('Play').click();
  for(let n=3;n<=5;n++){
    await page.clock.fastForward(7100);
    await step(page,n);
  }
  await control('Replay').click();
  await step(page,1);
  await control('Close example').click();
  await example.waitFor({state:'detached'});
  assert.equal(await active(page),'home-example');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log('Five-step homepage example passed for automatic and manual playback, reduced motion, stacked dialogs, focus and isolation.');
}finally{await browser.close()}
