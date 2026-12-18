import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
const html=await readFile(new URL('../docs/phase-8/outline-study.html',import.meta.url));
const address='http://127.0.0.1/outline-study.html';
const title='Meet on Thursdays at 6 p.m. 🌙';
const text='# Goal State\r\n- A voice for everyone\r\n\t- '+title+
  '\r\n\t\t- <b data-fiction>Listen</b>\r\n\r\n# Status Quo\r\n- A quiet room';
const expected={format:'harmonious-outline',version:1,frames:[
  {frame:'goal',nodes:[{depth:1,title:'A voice for everyone'},{depth:2,title},{depth:3,title:'<b data-fiction>Listen</b>'}]},
  {frame:'status',nodes:[{depth:1,title:'A quiet room'}]}
]};

async function walkthrough(width){
  const touch=width===320,errors=[],unexpected=[];
  const p=await browser.newPage({viewport:{width,height:touch?760:900},isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  p.setDefaultTimeout(5000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
  await p.route('**/*',route=>{
    const request=route.request();
    if(request.url()===address&&request.isNavigationRequest()&&request.method()==='GET')
      return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    unexpected.push(request.url());
    return route.abort();
  });
  const get=s=>p.locator(s);
  const use=button=>touch?button.tap():button.press('Enter');
  const press=id=>use(get('#'+id));
  const draft=get('#draft'),error=get('#error'),tree=get('#tree');
  async function check(){
    assert.equal(p.url(),address);
    assert.equal(await get('[data-fiction]').count(),0);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    assert.deepEqual(await p.evaluate(async()=>[
      localStorage.length,sessionStorage.length,document.cookie,
      (await indexedDB.databases()).length,(await caches.keys()).length
    ]),[0,0,'',0,0]);
    assert.deepEqual(errors,[]);
    assert.deepEqual(unexpected,[]);
  }
  async function save(id,extension){
    const [download]=await Promise.all([p.waitForEvent('download'),press(id)]);
    assert.equal(download.suggestedFilename(),'harmonious-outline.'+extension);
    const content=await readFile(await download.path(),'utf8');
    await download.delete();
    return content;
  }
  async function open(name,content,fail=false){
    const before=await draft.inputValue();
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),press('open')]);
    await picker.setFiles({name,mimeType:'text/plain',buffer:Buffer.from(content)});
    if(fail){
      await p.waitForFunction(()=>document.activeElement.id==='error');
      assert.match(await error.textContent(),/draft is unchanged/);
      assert.equal(await draft.inputValue(),before);
    }else await p.waitForFunction(()=>document.activeElement.id==='review');
  }
  await p.goto(address);
  assert.equal(await get('.node').count(),6);
  assert.equal(await get('h3').count(),3);
  await check();
  await draft.fill(text);
  for(const id of ['text','json'])assert(await get('#'+id).isDisabled());
  assert.equal(await tree.textContent(),'');
  await press('preview');
  assert.equal(await get('#review').evaluate(e=>document.activeElement===e),true);
  assert.deepEqual(await get('#tree small').allTextContents(),['Level 1','Level 2','Level 3','Level 1']);
  assert.match(await tree.innerText(),/<b data-fiction>Listen<\/b>/);
  await check();
  const plain=await save('text','txt'),json=await save('json','json');
  assert.equal(plain,text.replaceAll('\r','').replaceAll('\t','  ')+'\n');
  assert.deepEqual(JSON.parse(json),expected);
  for(const [name,data] of [['ideas.json',json],['ideas.txt',plain]]){
    await press('reset');
    await open(name,data);
    assert.equal(await draft.inputValue(),plain);
    assert.deepEqual(JSON.parse(await save('json','json')),expected);
    await check();
  }

  await use(get('.node').nth(1));
  assert.equal(await draft.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),title);
  await press('outdent');
  await press('preview');
  assert.match(await error.innerText(),/parent/);
  await use(draft);
  await draft.fill(plain);
  await draft.evaluate(e=>e.setSelectionRange(e.value.indexOf('- Meet'),e.value.indexOf('- Meet')));
  await press('indent');
  await press('preview');
  assert.match(await error.innerText(),/parent/);
  await draft.fill(json);
  await press('preview');
  await use(get('.node').last());
  assert.equal(await draft.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'A quiet room');
  await p.keyboard.insertText('A busy room');
  await press('preview');
  assert.match(await tree.innerText(),/A busy room/);

  for(const invalid of [
    'not JSON',{...expected,version:2},{...expected,workspace:{}},
    {...expected,frames:[{frame:'unknown',nodes:[{depth:1,title}]}]},
    {...expected,frames:[{frame:'goal',nodes:[{depth:2,title}]}]},
    {...expected,frames:[{frame:'goal',nodes:[{depth:1,title:'A\n- B'}]}]},
    {...expected,frames:[expected.frames[0],expected.frames[0]]},
    {...expected,frames:[{frame:'goal',nodes:[{depth:1,title,id:'extra'}]}]}
  ])await open('invalid.json',typeof invalid==='string'?invalid:JSON.stringify(invalid),true);
  await open('unsupported.csv',plain,true);
  await open('corrupt.txt',Buffer.from([0xc3,0x28]),true);
  await open('huge.txt','q'.repeat(256*1024+1),true);

  for(const malformed of ['- No heading','# Unknown\n- A','# Status Quo','# Goal State\n - Wrong indent',
    '# Status Quo\n- A\n# Status Quo\n- B','# Goal State\n'+'- A\n'.repeat(301),
    '# Goal State\n- '+'a'.repeat(601),
    '# Goal State\n'+Array.from({length:9},(_,i)=>'  '.repeat(i)+'- idea').join('\n')
  ]){
    await draft.fill(malformed);await press('preview');
    assert(await error.isVisible());
    assert.equal(await tree.textContent(),'');
    assert(await get('#json').isDisabled());
    assert(await get('#text').isDisabled());
  }
  await draft.fill('# Goal State\n'+Array.from({length:8},(_,i)=>'  '.repeat(i)+'- '+'m'.repeat(600)).join('\n'));
  await press('preview');
  assert.equal(await get('.node').count(),8);
  await check();
  await p.reload();
  assert.equal(await get('.node').count(),6);
  assert(!((await draft.inputValue()).includes(title)));
  await check();
  await p.close();
}
try{
  await walkthrough(1280);
  await walkthrough(320);
  console.log('Outline study passed for both formats, frame placement, line edits, corrupt drafts, file bounds, keyboard, touch and local isolation.');
}finally{await browser.close();}
