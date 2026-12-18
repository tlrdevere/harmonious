import assert from 'node:assert/strict';
import {alice,memoryStore,seedActor} from './accounts.test.mjs';
import {dialogueBrowser} from './dialogue-fixture.mjs';

// Ask Chromium to parse the actual manifest on an isolated secure origin.
// These checks do not install anything or rely on an app store or real account.
const store=memoryStore();
await seedActor(store,alice);
const {visit,browser,env,errors,writes}=await dialogueBrowser(store);
try{
  for(const [actor,width] of [[null,320],[alice,390]]){
    const page=await visit(actor,width);
    const requests=[];
    page.on('request',r=>requests.push(r));
    await page.goto(env.APP_ORIGIN+'/');
    await page.locator(actor?'body.accounts:not(.account-locked)':'#home-questionnaire').waitFor();
    if(actor)assert.equal(await page.locator('body').getAttribute('data-presentation'),'outline');
    const session=await page.context().newCDPSession(page);
    const {url,data,errors:issues}=await session.send('Page.getAppManifest');
    assert.equal(url,env.APP_ORIGIN+'/harmonious.webmanifest');
    assert.deepEqual(issues,[]);
    const manifest=JSON.parse(data);
    assert.equal(new URL(manifest.start_url,url).href,env.APP_ORIGIN+'/');
    const dimensions=await page.evaluate(async icons=>{
      const apple=document.querySelector('link[rel="apple-touch-icon"]');
      return Promise.all([apple.href,...icons].map(async src=>{
        const image=new Image();
        image.src=src;
        await image.decode();
        return [image.naturalWidth,image.naturalHeight];
      }));
    },manifest.icons.map(icon=>icon.src));
    assert.deepEqual(dimensions,[[180,180],[192,192],[512,512],[512,512]]);
    assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).length),0);
    assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
    assert(requests.every(r=>new URL(r.url()).origin===env.APP_ORIGIN&&r.method()==='GET'));
    if(!actor)assert(!requests.some(r=>r.url().includes('/api/workspace')));
    await page.close();
  }
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log('Home-screen launch passed for manifest parsing, icons, account gate and phone Outline without a service worker.');
}finally{await browser.close();}
