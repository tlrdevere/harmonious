// The authoring document has no origin credentials, database or publishing endpoint.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {buildEditor} from '../scripts/build-questionnaire-editor.mjs';
import {inspectProposal,proposalDigest} from '../scripts/questionnaire-publication.mjs';
import {LOCAL_VERSION,PILOT_VERSION} from '../dist/questionnaire-catalog.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const html=await buildEditor(),address='https://editor.test/';
assert(!/\/api\/|SUPABASE_|TEST_ACCOUNT|BEGIN (?:PUBLIC|PRIVATE) KEY/.test(html));
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const author='Example author',statement='Our library <b data-test>opens</b> on weekends.',note='Only a trial answer';

async function check(touch){
  const width=touch?320:1366,errors=[],requests=[];
  const page=await browser.newPage({viewport:{width,height:touch?740:870},isMobile:touch,hasTouch:touch});
  page.setDefaultTimeout(6000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route('**/*',route=>{
    if(route.request().url()===address&&route.request().isNavigationRequest())
      return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    requests.push(route.request().url());return route.abort();
  });
  const get=s=>page.locator(s);
  const use=s=>touch?get(s).tap():get(s).press('Enter');
  const upload=value=>get('#proposal-file').setInputFiles({name:'proposal.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  const waitForReview=()=>get('#download').waitFor();
  const rejected=()=>page.waitForFunction(()=>document.activeElement.id==='error'&&document.activeElement.textContent.length);
  async function layout(name){
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(page.url(),address);
    assert.equal(await page.title(),'Questionnaire editor · Harmonious');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),name+' overflow at '+width);
    assert.equal(await get('[data-test]').count(),0,'Treat imported text literally');
    assert.deepEqual(await page.evaluate(async()=>[
      localStorage.length,sessionStorage.length,document.cookie,(await indexedDB.databases()).length,(await caches.keys()).length
    ]),[0,0,'',0,0]);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  }
  async function download(){
    const pending=page.waitForEvent('download');
    await use('#download');
    const file=await pending,text=await readFile(await file.path(),'utf8');await file.delete();
    assert(!text.includes(note));
    const proposal=JSON.parse(text);
    assert.equal(proposal.change.author,author);
    await use('.digest > summary');
    assert.deepEqual(await get('.digest code').allTextContents(),[
      'node scripts/review-questionnaire.mjs inspect '+file.suggestedFilename(),proposal.base,await proposalDigest(proposal)
    ]);
    return proposal;
  }
  await page.goto(address);await layout('Catalog');
  assert(await get('#proposal-file').isHidden());
  await use('#blank');
  for(const [id,value] of Object.entries({title:'Fictional library',description:'Explore library hours.',author,id:'library-hours',
      'statement-1':statement,'topic-1':'Library'}))await get('#'+id).fill(value);
  await use('#add');
  await get('#statement-2').fill(statement);await get('#topic-2').fill('Schedule');
  await use('#review');await rejected();
  assert.equal(await get('#statement-2').inputValue(),statement);
  await get('#frame-2').selectOption('goal');
  await get('#direction-1').selectOption('right');
  await use('#review');await rejected();
  await get('#direction-1').selectOption('none');
  await layout('Draft with validation');
  await use('#review');await waitForReview();await layout('Proposal');
  await use('#preview');
  assert.notEqual(await get('#prompt-1').innerText(),await get('#prompt-2').innerText());
  await get('#rating-1').selectOption('4');
  await use('details:has(#note-2)>summary');await get('#note-2').fill(note);
  await layout('Participant preview');
  await use('#results');
  assert.match(await get('.outline').innerText(),/Only a trial answer/);
  assert.match(await get('.trial').innerText(),/without a Compass/);
  await layout('Map');
  await use('#return');
  const proposal=await download();
  assert.equal((await inspectProposal(proposal)).definition.version,'library-hours-v1');
  await use('#home');
  for(const invalid of [
    {...proposal,base:'0'.repeat(64)},
    {...proposal,change:{...proposal.change,items:[proposal.change.items[0],proposal.change.items[0]]}}
  ]){
    await upload(invalid);await rejected();assert.equal(await get('#download').count(),0);
  }
  await upload(proposal);await waitForReview();
  assert((await get('#differences').innerText()).includes(statement));
  await use('#preview');assert.equal(await get('#note-2').inputValue(),'');assert.equal(await get('#rating-1').inputValue(),'');
  await use('#home');

  await use('[aria-label="Revise '+PILOT_VERSION+'"]');
  assert(await get('#id').evaluate(el=>el.readOnly));
  await get('#author').fill(author);
  await get('#direction-4').selectOption('right');
  await use('#review');await waitForReview();
  const changes=await get('#differences').innerText();
  assert.match(changes,/Economic left/);assert.match(changes,/Economic right/);
  await layout('Pilot revision');
  await use('#preview');
  for(const id of [4,5,6,9])await get('#rating-'+id).selectOption('5');
  await use('#results');
  const [prior,next]=await get('.trial').allTextContents();
  assert.match(prior,/Economic 0/);assert.match(next,/Economic 10/);
  await use('#return');
  const revision=await inspectProposal(await download());
  assert.equal(revision.previous.version,PILOT_VERSION);
  assert.notEqual(revision.previous.scoring.version,revision.definition.scoring.version);
  await use('#home');
  await use('[aria-label="Copy '+LOCAL_VERSION+'"]');
  assert.equal(await get('#id').inputValue(),'');assert.equal(await get('[id^=statement-]').count(),4);
  await use('#back');
  await use('[aria-label="Retire '+LOCAL_VERSION+'"]');
  await get('#author').fill(author);await use('#review');await waitForReview();
  assert.equal(await get('#preview').count(),0);
  const retirement=await download();
  assert.deepEqual(retirement.change,{action:'retire',author,version:LOCAL_VERSION});
  await page.reload();await layout('Reload');
  assert.equal(await get('[aria-label="Retire '+LOCAL_VERSION+'"]').count(),1);
  await page.close();
}
try{await check(false);await check(true);}finally{await browser.close();}
console.log('Offline editor passed for draft validation, scoring review, keyboard, touch, file exchange, trial privacy and retirement.');
