import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT||resolve('node_modules/playwright/index.mjs')).href);
const fixture=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/activity.css"><style>body{font:16px system-ui;margin:12px}.topbar{display:flex;gap:8px;flex-wrap:wrap}button{padding:9px;border:1px solid #bdcedd;background:white;border-radius:6px}textarea{display:block;max-width:100%;width:30rem;height:8rem}</style></head><body data-presentation="outline"><header class="topbar"><span>Harmonious</span><div class="account-controls">Alice</div></header><main><label for="draft">Unfinished reply</label><textarea id="draft"></textarea></main><script type="module">
import {ActivityUI} from '/activity-ui.mjs';
const clone=v=>JSON.parse(JSON.stringify(v));
const event=(id,title,group='topic-one')=>({id,eventType:'reply',title,actorName:'Bob',recorderName:id==='one'?'Facilitator':null,body:'The complete explanation stays readable, including the detail that matters to this argument. '+id,contextLabel:'Shared comparison · Community needs',createdAt:'2026-10-23T15:00:00Z',read:false,suppressed:false,comparisonId:'comparison-one',groupKey:group,target:{type:'entry',entryId:id},route:{comparison:'comparison-one',entry:id,view:'argument'}});
const state={events:[event('one','Bob replied to your dispute'),event('two','Bob proposed a standstill')],calls:[],muted:false,session:'alice',allowOpen:false,fail:false,hold:false,held:[],pageSize:2,denied:new Set(),pending:false};
const account={actor:{id:'alice',name:'Alice'},controller:{ready:true,message:value=>state.message=value},facilitator:{epoch:0,context:null,operator:{id:'alice',name:'Alice'},switchTo:async function(context){if(state.pending)return false;this.context=context;this.epoch++;account.actor={id:'alice',name:'Alice'};ui.sync();return true;}}};
const count=()=>state.events.filter(e=>!e.read&&!e.suppressed&&!state.denied.has(e.id)).length;
account.request=async(path,body)=>{state.calls.push({path,body});if(state.fail)throw Error('Offline fixture');const url=new URL(path,location.origin);if(url.pathname==='/api/activity'){
 const all=state.events.filter(e=>!state.denied.has(e.id)&&(url.searchParams.get('filter')!=='unread'||!e.read&&!e.suppressed)),start=Number(url.searchParams.get('cursor')||0),items=clone(all.slice(start,start+state.pageSize)),data={actorId:state.session,items,unreadCount:count(),nextCursor:start+state.pageSize<all.length?String(start+state.pageSize):null,snapshotToken:items.map(e=>e.id).join(','),mutedComparisons:state.muted?['comparison-one']:[]};
 if(state.hold){await new Promise(r=>state.held.push(r));}return data;}
 if(path==='/api/activity/read'){assertToken(body);for(const item of state.events)if(body.ids.includes(item.id)){item.read=body.read;if(!body.read)item.suppressed=false;}return {actorId:state.session,unreadCount:count()};}
 if(path==='/api/activity/mute'){state.muted=body.muted;return {actorId:state.session};}throw Error('Unexpected path '+path);};
function assertToken(body){if(!body.ids.every(id=>body.snapshotToken.split(',').includes(id)))throw Error('Snapshot mismatch');}
account.openActivity=async id=>{state.calls.push({path:'open',id});if(!state.allowOpen)return false;if(state.denied.has(id)){const e=Error('Unavailable');e.status=404;throw e;}history.replaceState(null,'','#comparison=comparison-one&entry='+id+'&view=argument&layout='+document.body.dataset.presentation);return true;};
const ui=new ActivityUI(account);window.fixture={state,account,ui,event,add:(id)=>state.events.unshift({...event(id,'New reply '+id),suppressed:state.muted}),release:()=>{state.hold=false;state.held.splice(0).forEach(r=>r());}};
</script></body></html>`;
const server=createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;if(name==='/'){res.setHeader('content-type','text/html');res.end(fixture);return;}if(!['/activity-ui.mjs','/activity.css'].includes(name)){res.writeHead(404);res.end();return;}res.setHeader('content-type',name.endsWith('.css')?'text/css':'text/javascript');res.end(await readFile(resolve('dist',name.slice(1))));}catch(error){res.writeHead(500);res.end(error.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'msedge'}),page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('#activity-open[data-unread="2"]').waitFor();
 const dialog=page.locator('#activity-dialog'),card=id=>dialog.locator('[data-activity-id="'+id+'"]'),button=name=>dialog.getByRole('button',{name,exact:true}),idle=()=>page.waitForFunction(()=>window.fixture&&!fixture.ui.inflight&&!fixture.ui.mutating),reads=()=>page.evaluate(()=>fixture.state.calls.filter(c=>c.path==='/api/activity/read'));
 // The inbox overlays the current editor without replacing text or marking read.
 await page.locator('#draft').fill('An unfinished response with its selection kept.');await page.locator('#draft').evaluate(el=>el.setSelectionRange(3,13));await page.locator('#activity-open').click();await idle();assert.match(await card('one').innerText(),/Recorded by Facilitator/);assert.equal((await reads()).length,0);
 await button('Close').click();assert.equal(await page.locator('#draft').inputValue(),'An unfinished response with its selection kept.');assert.deepEqual(await page.locator('#draft').evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),[true,3,13]);
 await page.locator('#activity-open').click();await idle();await card('one').getByRole('button',{name:'Open activity',exact:true}).click();await idle();assert.equal((await reads()).length,0,'A cancelled leave guard cannot mark an item read.');assert.match(await dialog.innerText(),/unread status are unchanged/);
 await page.evaluate(()=>fixture.state.allowOpen=true);await card('one').getByRole('button',{name:'Open activity',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('activity-dialog').open);await idle();assert.match(page.url(),/entry=one/);assert.match(page.url(),/layout=outline/);assert.equal((await reads()).length,1);assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'1');
 await page.locator('#activity-open').click();await idle();await card('one').getByRole('button',{name:'Mark unread',exact:true}).click();await idle();assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'2');await button('Unread').click();await idle();assert.equal(await dialog.locator('.activity-item').count(),2);await button('All').click();await idle();
 // Snapshot IDs limit the batch to included items even when a new event arrives.
 // A poll must not eject a keyboard user from the currently focused event.
 const markOne=card('one').getByRole('button',{name:'Mark read',exact:true});
 await markOne.focus();
 const onControl=locator=>locator.evaluate(el=>el===document.activeElement);
 await page.evaluate(()=>{fixture.state.hold=true;fixture.ui.refresh({force:true});});
 await page.waitForFunction(()=>fixture.state.held.length===1);
 assert(await onControl(markOne),'Focus lost during an Activity refresh');
 await page.keyboard.press('Enter');
 await page.evaluate(()=>{fixture.state.hold=false;fixture.release();});
 await idle();
 assert(await onControl(markOne),'Focus lost after replacing an Activity card');
 assert.match(await markOne.evaluate(el=>document.getElementById(el.getAttribute('aria-describedby').split(' ')[0]).textContent),/Bob replied/);
 await page.evaluate(()=>fixture.add('three'));await button('Mark shown items read').click();await idle();assert.deepEqual(await page.evaluate(()=>fixture.state.events.filter(e=>!e.read).map(e=>e.id)),['three']);
 await button('Load older activity').click();await idle();assert.equal(await dialog.locator('.activity-item').count(),3);
 await button('Mute this comparison').click();await idle();await page.evaluate(()=>fixture.add('four'));await button('Refresh').click();await idle();assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'1','Muted arrivals leave the earlier unread count intact.');assert.match(await card('four').innerText(),/Muted when received/);
 await button('Unmute this comparison').click();await idle();assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'1','Unmute does not replay suppressed alerts.');await card('four').getByRole('button',{name:'Mark read',exact:true}).click();await idle();await card('four').getByRole('button',{name:'Mark unread',exact:true}).click();await idle();assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'2','Explicit Mark unread restores an alert.');
 assert.match(await dialog.locator('.activity-group-tools').first().innerText(),/Muting stops new alerts. People can still reply/);
 // Failed background refresh retains the list and does not touch the draft.
 await page.evaluate(()=>fixture.state.fail=true);await button('Refresh').click();await idle();assert.equal(await dialog.locator('.activity-item').count(),4);assert.match(await dialog.innerText(),/could not refresh/);await page.evaluate(()=>fixture.state.fail=false);await button('Refresh').click();await idle();
 // Disappeared permissions remove old wording on opening, then normal refresh.
 await page.evaluate(()=>fixture.state.denied.add('two'));await card('two').getByRole('button',{name:'Open activity',exact:true}).click();await idle();assert.equal(await card('two').count(),0);assert.match(await dialog.innerText(),/no longer available/);
 for(const width of [390,320]){await page.setViewportSize({width,height:720});await page.evaluate(()=>document.documentElement.style.fontSize='20px');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));await mkdir('build/design-review',{recursive:true});await page.screenshot({path:'build/design-review/activity-'+width+'.png'});}
 // Stale network replies cannot repopulate another identity's inbox.
 await page.evaluate(()=>{fixture.state.hold=true;fixture.ui.refresh({force:true});});await page.waitForFunction(()=>fixture.state.held.length===1);await page.evaluate(()=>{fixture.account.actor={id:'charlie',name:'Charlie'};fixture.account.facilitator.operator={id:'charlie',name:'Charlie'};fixture.state.session='charlie';fixture.state.events=[];fixture.ui.sync();fixture.release();});await idle();assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'0');assert.equal(await dialog.locator('.activity-item').count(),0);assert.equal(await dialog.evaluate(el=>el.open),false);
 // Facilitation must explicitly return through its existing guard before reading.
 await page.evaluate(()=>{fixture.account.actor={id:'participant',name:'Participant'};fixture.account.facilitator.context={participantId:'participant'};fixture.account.facilitator.epoch++;fixture.state.session='alice';fixture.ui.sync();fixture.state.calls=[];});await page.locator('#activity-open').click();assert.match(await dialog.innerText(),/Return to your account/);assert.equal(await page.evaluate(()=>fixture.state.calls.length),0);await page.evaluate(()=>fixture.state.pending=true);await button('Return to my account').click();assert.match(await dialog.innerText(),/Finish or cancel/);await page.evaluate(()=>fixture.state.pending=false);await button('Return to my account').click();await idle();assert.equal(await page.evaluate(()=>fixture.account.facilitator.context),null);
 // The server can identify a different cookie session before workspace refresh.
 await page.evaluate(()=>{fixture.state.session='someone-else';fixture.state.events=[fixture.event('private','Private wording from another account')];});await button('Refresh').click();await idle();assert.equal(await dialog.locator('.activity-item').count(),0);assert.equal(await page.locator('#activity-open').getAttribute('data-unread'),'0');assert.match(await dialog.innerText(),/account changed/);assert.doesNotMatch(await dialog.innerText(),/Private wording/);
 assert.deepEqual(errors,[]);console.log('Activity browser checks passed: drafts, exact opening, read snapshots, mute, pagination, failure, mobile and identity isolation.');
}finally{await browser.close();server.close();}
