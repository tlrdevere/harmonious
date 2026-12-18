import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {openPortable} from '../tests/open-portable.mjs';
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT).href:'playwright');
const browser=await chromium.launch({channel:process.env.HARMONIOUS_BROWSER||'chromium'});
try{
  for(const width of [1280,320]){
    const phone=width===320;
    const context=await browser.newContext({viewport:{width,height:860},isMobile:phone,hasTouch:phone,reducedMotion:'reduce'});
    const page=await context.newPage(),errors=[];
    page.on('request',r=>{if(!r.isNavigationRequest())errors.push('Unexpected request '+r.url().slice(0,100));});
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(5500);
    await openPortable(page,'Harmonious-discussion.html');
    const header=page.locator('#phase-seven'),review=page.locator('.understanding-review');
    const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    await review.waitFor();
    assert.equal(await review.locator('li').count(),2);
    assert.match(await review.innerText(),/Partly accurate[\s\S]*That captures my view/);
    await fit();
    const button=name=>header.getByRole('button',{name,exact:true});
    const actor=header.locator('select');
    await actor.selectOption({label:'Blair'});
    await review.waitFor();
    assert.equal(await review.getByRole('button',{name:'Check again'}).count(),0);
    await actor.selectOption({label:'Alex'});
    await review.getByRole('button',{name:'Check again'}).waitFor();
    await button('Argument').click();
    await page.locator(phone?'.outline-dialogue-entry:visible':'.dialogue-branch:visible').first().waitFor();
    await fit();
    await button('Understanding').click();
    await review.waitFor();
    await review.getByRole('button',{name:'Check again'}).click();
    await page.locator('#interaction-comment').fill('A practice draft');
    page.once('dialog',d=>d.dismiss());
    await button('Argument').click();
    assert.equal(await page.locator('#interaction-comment').inputValue(),'A practice draft');
    // Both people use the actual portable composer. Expand a long
    // restatement and confirm that the reply is attributed to its owner.
    const text='The meetings alternate between mornings and evenings. '.repeat(6).trim();
    await page.locator('#interaction-comment').fill(text);
    const action=name=>page.locator('.discussion-popover').getByRole('button',{name,exact:true});
    await action('Send request').click();
    await review.locator('li').nth(2).waitFor();
    await actor.selectOption({label:'Blair'});
    await action('Respond').click();
    await page.locator('input[value="partly_accurate"]').check();
    await page.locator('#interaction-comment').fill('Any daytime hour would work.');
    await action('Send response').click();
    await review.locator('li').nth(2).waitFor();
    await actor.selectOption({label:'Alex'});
    const latest=review.locator('li').last();
    await latest.locator('summary').click();
    assert((await latest.innerText()).includes(text));
    assert.match(await latest.innerText(),/Blair · Partly accurate[\s\S]*Any daytime hour would work/);
    await fit();
    assert.deepEqual(errors,[]);
    console.log(width+'px offline example passed for actor switching, corrections, return navigation and draft cancellation.');
    await context.close();
  }
}finally{await browser.close();}
