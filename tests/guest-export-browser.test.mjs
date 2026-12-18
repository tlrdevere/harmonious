import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {LOCAL_VERSION} from '../dist/questionnaire-catalog.mjs';
import {PILOT_ITEMS,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const assets=await clientAssets(),origin='https://harmonious.example',errors=[];
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
try{
  const page=await browser.newPage({viewport:{width:320,height:568},serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  // Load the packaged styles and export module on their own. Every request,
  // including any attempt to load a source URL, stays inside this fixture.
  const body=assets['/'].body.split('<body')[0]+'<body class="accounts"><button>Other workspace content</button></body></html>';
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),asset=assets[url.pathname];
    if(url.origin!==origin||req.method()!=='GET'||!asset||url.search){
      errors.push('Unexpected request '+url.pathname);return route.abort();
    }
    return route.fulfill({body:url.pathname==='/'?body:asset.body,contentType:asset.type});
  });
  await page.goto(origin+'/');
  const dialog=page.getByRole('dialog',{name:'Export outline'});
  const notes=dialog.getByRole('checkbox',{name:'Include notes and sources'});
  const open=async map=>{
    await page.locator('body > button').focus();
    await page.evaluate(async map=>{
      const {openGuestExport}=await import('/guest-export.mjs');
      const original=JSON.stringify(map);
      openGuestExport(map);
      if(original!==JSON.stringify(map))throw Error('Export changed the map');
      await document.fonts.ready;
    },map);
    await dialog.waitFor();
    assert(await dialog.evaluate(el=>el.matches(':modal')&&el.scrollWidth<=el.clientWidth+1));
    assert.equal(await notes.isChecked(),false);
  };
  const download=async()=>{
    const pending=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'Download text'}).click();
    const file=await pending;
    assert.equal(file.suggestedFilename(),'harmonious-outline.txt');
    const text=await readFile(await file.path(),'utf8');
    await file.delete();
    return text;
  };
  const create=()=>createOwnedMap({maps:[],participants:[],ideas:[]},{name:'My worldview',personName:'Private identity'});
  const map=startQuestionnaire(create());
  submitQuestionnaire(map,Object.fromEntries(PILOT_ITEMS.map(({id})=>[id,{rating:id%5+1,note:'Private note '+id}])));
  const parent=map.nodes.find(n=>n.questionnaireItem===4);
  const literal='<img src="https://example.invalid/"> & a long word '+('x'.repeat(150));
  map.nodes.push({id:'nested',parent:parent.id,title:literal,summary:'A reason',details:'Hidden details',
    sourceTitle:'Reference',sourceUrl:'https://example.invalid/source'});
  map.relations.push({id:'edge',from:'nested',to:parent.id,type:'reason',note:'Connection note'});
  await open(map);
  assert.equal(await dialog.locator('img').count(),0);
  const text=await download();
  assert(text.includes(literal));
  assert.match(text,/Compass estimate · Economic 1.7 \(3\/3 rated\) · Social 1.7 \(3\/3 rated\)/);
  assert.match(text,/Philosophy[\s\S]+Those who contribute most/);
  assert.match(text,/Under \d+\n +A reason/);
  assert.match(text,/\d+ is a reason for \d+/);
  assert.doesNotMatch(text,/Private identity|Private note|Hidden details|Connection note|Reference|\/source|Other workspace content/);
  for(const {statement} of PILOT_ITEMS)assert(text.includes(statement));
  assert(!text.includes(map.id));
  await notes.check();
  const annotated=await download();
  for(const line of ['Private note 4','Hidden details','Connection note','Reference','https://example.invalid/source'])
    assert(annotated.includes(line));
  assert(!annotated.includes('Private identity'));
  await notes.uncheck();
  assert.equal(await download(),text);

  await page.evaluate(()=>{window.print=()=>document.body.dataset.printed='yes';});
  await dialog.getByRole('button',{name:'Print or save PDF'}).click();
  assert.equal(await page.locator('body').getAttribute('data-printed'),'yes');
  await page.emulateMedia({media:'print'});
  assert(await page.locator('body > button').isHidden());
  assert(await page.locator('#guest-export-print').isHidden());
  assert(await dialog.locator('.guest-outline').isVisible());
  assert(!(await dialog.innerText()).includes('Private note'));
  const pdf=await page.pdf({format:'A4'});
  assert((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length>1,'The printed outline spans multiple pages');
  await page.emulateMedia({media:'screen'});
  await page.keyboard.press('Escape');
  await page.locator('#guest-export').waitFor({state:'detached'});
  assert(await page.locator('body > button').evaluate(el=>document.activeElement===el));

  await page.setViewportSize({width:1366,height:840});
  const draft=startQuestionnaire(create(),LOCAL_VERSION);
  saveQuestionnaireDraft(draft,{4:{rating:5,note:'Local detail'}});
  await open(draft);
  const draftText=await download();
  assert.match(draftText,/Local participation · Draft[\s\S]+Philosophy[\s\S]+5\/5 · Strongly agree/);
  assert.doesNotMatch(draftText,/Compass|Local detail/);
  await dialog.getByRole('button',{name:'Close'}).click();
  await page.locator('#guest-export').waitFor({state:'detached'});
  await open(create());
  const blankText=await download();
  assert.match(blankText,/Status Quo[\s\S]+Transformative Action[\s\S]+Goal State/);
  assert.doesNotMatch(blankText,/Compass|Draft|Local detail/);
  assert.deepEqual(errors,[]);
  console.log('Guest text and printable outlines passed for nested ideas, optional notes, connections, Philosophy, scoring, drafts and blank maps.');
}finally{await browser.close();}
