// Cross-screen keyboard navigation, independent of the component walkthroughs.
// The practice server uses only in-memory maps and fictional accounts.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {startReview} from '../scripts/review-phase-3f.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||(process.platform==='win32'?'msedge':'chromium')});
const {origin,server}=await startReview();
try{
  const page=await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const control=selector=>page.locator(selector);
  const enter=selector=>control(selector).press('Enter');
  const main=page.getByRole('main');
  const focused=async selector=>assert(await control(selector).evaluate(el=>el===document.activeElement),'Focus expected on '+selector);
  const ax=await page.context().newCDPSession(page);
  async function descriptions(name){
    const {nodes}=await ax.send('Accessibility.getFullAXTree');
    return nodes.filter(n=>!n.ignored&&n.role.value==='button'&&n.name.value===name).map(n=>n.description?.value);
  }
  async function skipTo(id,selector){
    const url=page.url();
    assert.equal(await main.count(),1);
    assert.equal(await main.getAttribute('id'),id);
    const link=page.getByRole('link',{name:'Skip to main content'});
    await link.focus();
    assert(await link.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return box.width>80&&box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight;
    }));
    await page.keyboard.press('Enter');
    await focused(selector);
    assert.equal(page.url(),url,'Skipping controls must preserve the selected map or discussion');
  }
  await page.goto(origin);
  await page.getByText('Returning visit').press('Enter');
  await control('#library-workspace').waitFor();
  await skipTo('library-workspace','#library-workspace h1');
  await control('#activity-open[data-unread="2"]').waitFor();
  await enter('#activity-open');
  const inbox=page.getByRole('dialog',{name:'Activity'});
  // Cached groups can be visible before the refresh enables the filters.
  await control('#activity-dialog[aria-busy=false] .activity-group > summary').first().waitFor();
  // Native summary names are exposed by Chromium as disclosure controls.
  const activityTree=await ax.send('Accessibility.getFullAXTree');
  for(const name of ['Maya Chen','Noah Reed']){
    assert(activityTree.nodes.some(node=>node.name?.value.includes('evening shifts · 1 event · '+name)));
  }
  const unread=inbox.getByRole('button',{name:'Unread',exact:true});
  await unread.press('Enter');
  await page.locator('#activity-dialog[aria-busy=false] .activity-group').first().waitFor();
  assert.equal(await unread.getAttribute('aria-pressed'),'true');
  await inbox.locator('summary').first().press('Enter');
  await inbox.getByRole('button',{name:'Mark read',exact:true}).first().press('Enter');
  await control('#activity-feedback').filter({hasText:'1 item shown'}).waitFor();
  await focused('#activity-feedback');
  await page.keyboard.press('Escape');
  await focused('#activity-open');
  await enter('#individual-mode');
  const open=await descriptions('Open map');
  assert.equal(open.length,3);
  assert(open.some(s=>/Our neighborhood.*Shared with beta participants/.test(s)));
  assert(open.some(s=>/Work and care.*Private/.test(s)));
  await control('#library-search').fill('absent');
  assert.equal(await control('#library-result-status').innerText(),'No matches');
  await control('#library-search').fill('neighborhood');
  assert.equal(await control('#library-result-status').innerText(),'1 match');
  await page.keyboard.press('Tab');
  await focused('#library-results [data-return-key^="map:"]');
  await page.keyboard.press('Enter');
  await control('#outline-map').waitFor();
  await focused('#map-heading');
  await skipTo('editor-main','#map-heading');
  await enter('#map-settings');
  await page.getByRole('dialog',{name:/map/i}).waitFor();
  await page.setViewportSize({width:320,height:430});
  await page.evaluate(()=>document.documentElement.style.fontSize='32px');
  assert(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.keyboard.press('Escape');
  await focused('#map-settings');
  await enter('#comparison-mode');
  await control('.library-conversations').first().press('Enter');
  await control('#comparison-context-title').waitFor();
  await skipTo('comparison-workspace','#comparison-context-title');
  await enter('#discover-mode');
  await enter('#home-explore');
  await control('#library-search').waitFor();
  // Search is usable while sharing permissions are still being checked.
  // Read the accessibility tree once the shared map buttons have rendered.
  await page.getByRole('button',{name:'View map',exact:true}).first().waitFor();
  const shared=await descriptions('View map');
  assert(shared.some(s=>/My worldview.*Maya Chen/.test(s)));
  assert(shared.some(s=>/My worldview.*Noah Reed/.test(s)));
  await control('#library-search').fill('My worldview');
  await enter('#discovery-compass');
  assert.equal(await control('#library-result-status').innerText(),'2 matches');
  await control('.compass-map-choice').first().press('Enter');
  assert(await control('.compass-detail h3').evaluate(el=>el===document.activeElement&&el.ariaDescribedByElements?.[0]?.textContent.startsWith('By ')));
  await page.emulateMedia({forcedColors:'active'});
  await skipTo('library-workspace','#library-workspace h1');
  assert(await control('#discovery-compass').evaluate(el=>getComputedStyle(el).textDecorationLine.includes('underline')));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await ax.detach();
  assert.deepEqual(errors,[]);
  console.log('Workspace landmarks, keyboard skip, accessible map descriptions, comparison context, doubled text and forced colors passed.');
}finally{await browser.close();server.close();}
