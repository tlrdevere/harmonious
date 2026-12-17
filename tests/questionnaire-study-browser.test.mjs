// The study is a self-contained document. Route only that document, then
// exercise it through keyboard and touch without a server, account or storage.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {buildStudy} from '../scripts/build-questionnaire-study.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const html=await buildStudy(),address='https://questionnaire.test/';
const title='A fictional neighborhood',comment='I would choose a different priority.';
const note='Reading rooms <em data-study-marker>near the park</em>';
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});

async function study(width){
  const touch=width===320,errors=[],requests=[];
  const p=await browser.newPage({viewport:{width,height:touch?740:900},isMobile:touch,hasTouch:touch,reducedMotion:'reduce'});
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
  await p.route('**/*',route=>{
    const r=route.request();
    if(r.url()===address&&r.isNavigationRequest()&&r.method()==='GET')
      return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    requests.push(r.resourceType());
    return route.abort();
  });
  const get=s=>p.locator(s);
  const use=s=>touch?get(s).tap():get(s).press('Enter');
  const start=id=>use('[data-start="'+id+'"]');
  const rate=(id,value)=>get('#rating-'+id).selectOption(String(value));
  async function check(screen){
    await p.evaluate(()=>document.fonts.ready);
    assert.equal(p.url(),address);
    assert.equal(await p.title(),'Questionnaires · Harmonious','Leave typed text out of browser history');
    assert.equal(await p.evaluate(()=>innerWidth),width);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),
      screen+' overflows at '+width);
    assert.equal(await get('[data-study-marker]').count(),0);
    assert.deepEqual(await p.evaluate(async()=>[
      localStorage.length,sessionStorage.length,document.cookie,
      (await indexedDB.databases()).length,(await caches.keys()).length
    ]),[0,0,'',0,0]);
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
  }
  await p.goto(address);
  await check('Library');
  await start('full');
  assert.equal(await get('[id^="rating-"]').count(),30);
  await use('#home');
  await start('local');
  assert.equal(await get('[id^="rating-"]').count(),4);
  assert.equal(await get('#rating-1').inputValue(),'');
  await use('#build');
  assert(await get('#answer-error').evaluate(el=>el.textContent&&document.activeElement===el));
  await use('details:has(#note-1) > summary');
  await get('#note-1').fill(note);
  await use('#build');
  assert((await get('#nodes').innerText()).includes(note));
  assert.equal(await get('#score-info, #fit').count(),0);
  await check('Map from note only');

  await use('#home');
  await start('short');
  assert.equal(await get('[id^="rating-"]').count(),12);
  for(const [id,value] of [[4,5],[5,3],[9,2]])await rate(id,value);
  await check('Questionnaire');
  await use('#build');
  assert.equal(await get('#fit').isVisible(),false);
  await use('#edit-answers');
  assert.equal(await get('#rating-4').inputValue(),'5');
  await rate(6,4);
  await use('#build');
  const score=await get('#score-info').innerText();
  assert.match(score,/4 of 6 eligible statements rated/);
  assert.match(score,/Economic −7\.5/);
  assert.match(score,/Social −2\.5/);
  await use('#score-info summary');
  assert.equal(await get('#score-info .breakdown').count(),6);
  await check('Score explanation');
  await use('#score-info summary');
  await get('#fit').selectOption('partial');
  await get('#comment').fill(comment);
  await use('#save-feedback');
  assert.equal(await get('#score-info').innerText(),score);
  assert(!(await get('#nodes').textContent()).includes(comment));
  await check('Scored map and private feedback');
  await use('#home');
  await use('#sample');
  assert.equal(await get('#comment').inputValue(),'');
  await use('#home');
  await start('short');
  assert.equal(await get('#comment').inputValue(),comment);
  await use('#clear-feedback');
  assert.equal(await get('#comment').inputValue(),'');
  await get('#fit').selectOption('close');
  await get('#comment').fill(comment);
  await use('#save-feedback');
  await use('#edit-answers');
  await rate(4,1);
  await use('#build');
  assert.notEqual(await get('#score-info').innerText(),score);
  assert.equal(await get('#comment').inputValue(),'');

  // Reverse only the scoring direction of #4 between two custom versions.
  // Equal ratings now yield different points, each with its own feedback.
  async function tryVersion(){
    await use('#create-version');
    assert.equal(await get('#rating-4').inputValue(),'');
    await rate(4,2);
    for(const id of [5,6,11])await rate(id,3);
    await use('#build');
    assert.equal(await get('#comment').inputValue(),'');
    return get('#score-info').innerText();
  }
  await use('#home');
  await use('#design');
  await check('Designer');
  await get('#title').fill(title);
  await get('#statement-4').fill(note);
  for(const id of [4,9])await get('#direction-'+id).selectOption('none');
  await use('#create-version');
  await get('#version-error').waitFor();
  assert((await get('#version-error').innerText()).trim());
  await get('#direction-4').selectOption('left');
  const prior=await tryVersion();
  assert.match(prior,/Economic 2\.5/);
  assert((await get('#nodes').innerText()).includes(note));
  await get('#fit').selectOption('misses');
  await get('#comment').fill(comment);
  await use('#save-feedback');
  await use('#home');
  await use('#design');
  await get('#direction-4').selectOption('right');
  await use('#test-scoring');
  assert.deepEqual(await get('#trial-scores b').allTextContents(),[
    'Economic −10.0  ·  Social −3.3','Economic 0.0  ·  Social −3.3'
  ]);
  await get('#trial-rating').selectOption('3');
  assert((await get('#trial-scores b').allTextContents()).every(text=>text==='Economic 0.0  ·  Social 0.0'));
  await check('Trial comparison');
  await p.keyboard.press('Escape');
  assert.equal(await get('dialog[open]').count(),0);
  assert.match(await tryVersion(),/Economic −2\.5/);
  await check('Revised scoring');
  await use('#home');
  await check('Version history');
  await start('custom-v1');
  assert.equal(await get('#score-info').innerText(),prior);
  assert.equal(await get('#comment').inputValue(),comment);
  assert.equal(await get('#fit').inputValue(),'misses');

  await p.reload();
  assert.equal(await get('[data-start^="custom-"]').count(),0);
  await start('local');
  assert.equal(await get('#note-1').inputValue(),'');
  await use('#home');
  await use('#sample');
  await get('#score-info').waitFor();
  assert.equal(await get('#comment').inputValue(),'');
  await check('Fresh sample');
  await use('#edit-answers');
  await rate(1,3);
  await use('#home');
  await use('#sample');
  assert.equal(await get('#rating-1').inputValue(),'3');
  await use('#home');
  await use('#design');
  await get('#template').selectOption('blank');
  await p.getByRole('button',{name:'Use template'}).press('Enter');
  assert.equal(await get('#template').inputValue(),'blank');
  await get('#title').fill('A town meeting');
  await get('#statement-1').fill('I can attend meetings.');
  await use('#add-item');
  await get('#statement-2').fill('People can submit written comments.');
  await get('#frame-2').selectOption('goal');
  await use('[data-remove="1"]');
  await use('#create-version');
  await rate(2,5);
  await use('#build');
  assert.match(await get('#nodes').innerText(),/Goal State/);
  assert.equal(await get('#score-info').count(),0);
  await check('Custom map-only result');
  await p.close();
}
try{
  for(const width of [1366,320])await study(width);
  console.log('Offline questionnaire study passed for keyboard, touch, draft versions, private feedback and clean reload.');
}finally{await browser.close();}
