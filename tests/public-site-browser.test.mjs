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
    await back.click();

    const register=page.locator('#home-register');
    await register.waitFor();
    assert.equal((await register.innerText()).trim(),'Register');
    assert(await register.evaluate(el=>{
      const signIn=document.getElementById('home-signin');
      const a=signIn.getBoundingClientRect(),b=el.getBoundingClientRect();
      return b.top>=a.bottom&&b.left<a.right&&b.right>a.left&&
        getComputedStyle(el).textDecorationLine.includes('underline')&&
        parseFloat(getComputedStyle(el).fontSize)<parseFloat(getComputedStyle(signIn).fontSize);
    }),'Register is a smaller, underlined action directly below Sign in');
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
    await back.click();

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
