import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {availabilityMonitor} from '../scripts/availability-alerts.mjs';

const secret='confidential-fixture@example.invalid';
const script=fileURLToPath(new URL('../scripts/availability-alerts.mjs',import.meta.url));
const run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:10000});
const drill=run();
assert.equal(drill.status,0);
assert.deepEqual(JSON.parse(drill.stdout),{offline:true,ok:true,
  events:['outage','missed','resumed','recovered','privacy','recovered']});
const rejected=run(secret);
assert.equal(rejected.status,1);
assert.deepEqual(JSON.parse(rejected.stdout),{offline:true,ok:false});
assert.equal(rejected.stderr,'');

const firstDue=Date.UTC(2026,11,16),slot=n=>firstDue+n*300_000;
const session={actor:null,canManageTestAccounts:false,configured:true,signup:{mode:'public'}};
let failure=false,override={},cache='no-store',requests=0;
const options={environment:'beta',origin:'https://beta.example',expectedSignup:'public',firstDue,send:request=>{
  requests++;
  if(failure)throw Error(secret);
  if(request.url.endsWith('/api/session'))return Response.json({...session,...override},{headers:{'cache-control':cache}});
  if(request.url.endsWith('/beta-boot.mjs'))return new Response("HARMONIOUS_ACCOUNTS=true;import('./app.mjs')",
    {headers:{'content-type':'text/javascript'}});
  return new Response('accounts.css <script src="./beta-boot.mjs"></script>',{headers:{'content-type':'text/html'}});
}};
const events=async monitor=>{
  const list=[];
  assert(await monitor.deliver(event=>{list.push(event);return true;}));
  assert(!JSON.stringify(list).includes(secret));
  return list;
};
assert.throws(()=>availabilityMonitor({...options,environment:secret}),/Invalid monitor setup/);
const monitor=availabilityMonitor(options);
await assert.rejects(monitor.check(firstDue+1),/Invalid check time/);
assert.throws(()=>monitor.watch(NaN),/Invalid clock/);
failure=true;
await monitor.check(slot(0));
await monitor.check(slot(0)); // Duplicating a slot cannot create a second failure.
assert.equal(requests,1);
failure=false;
await monitor.check(slot(1));
failure=true;
await monitor.check(slot(2));
assert.deepEqual(await events(monitor),[]);
await monitor.check(slot(3));
await monitor.check(slot(4));
const outage={environment:'beta',at:slot(3),event:'outage',stage:'home',reason:'transport'};
assert.equal(await monitor.deliver(()=>{throw Error(secret);}),false);
assert.equal(await monitor.deliver(()=>{}),false);
failure=false;
await monitor.check(slot(5));
await monitor.check(slot(6));
assert.deepEqual(await events(monitor),[outage,{environment:'beta',at:slot(5),event:'recovered'}]);
assert.deepEqual(await events(monitor),[]);

// A stopped scheduler must be detectable even before the first request.
const stopped=availabilityMonitor(options),before=requests;
stopped.watch(firstDue+59_999);
assert.deepEqual(await events(stopped),[]);
stopped.watch(firstDue+60_000);
stopped.watch(slot(3));
await stopped.check(slot(1)); // Missed, too late for this result to restore health.
assert.equal(requests,before);
assert.deepEqual(await events(stopped),[{environment:'beta',at:firstDue+60_000,event:'missed'}]);
failure=true;
await stopped.check(slot(3));
assert.deepEqual(await events(stopped),[{environment:'beta',at:slot(3),event:'resumed'}]);
await stopped.check(slot(4));
assert.equal((await events(stopped))[0].event,'outage');
failure=false;
await stopped.check(slot(6)); // A gap is detected even when the independent clock was paused too.
assert.deepEqual((await events(stopped)).map(e=>e.event),['missed','resumed','recovered']);

// A stale successful check cannot clear a newer outage when it completes late.
let complete;
const slow=new Promise(resolve=>{complete=resolve;});
const late=availabilityMonitor({...options,send:request=>{
  if(request.url.endsWith('/api/session'))return slow.then(()=>options.send(request));
  return options.send(request);
}});
const old=late.check(slot(0));
await new Promise(resolve=>setImmediate(resolve));
late.watch(firstDue+60_000);
failure=true;
await late.check(slot(1));
await late.check(slot(2));
failure=false;
complete();
await old;
assert.deepEqual((await events(late)).map(e=>e.event),['missed','resumed','outage']);

// A new privacy issue interrupts an existing outage immediately. No account
// details, provider messages or transport settings appear in the notice.
const risk=availabilityMonitor(options);
failure=true;
await risk.check(slot(0));
await risk.check(slot(1));
failure=false;
override={actor:{name:secret}};
await risk.check(slot(2));
await risk.check(slot(3));
override={signup:{mode:'invite'}};
await risk.check(slot(4));
cache='public';
await risk.check(slot(5));
override={};
cache='no-store';
await risk.check(slot(6));
const privacy=(n,reason)=>({environment:'beta',at:slot(n),event:'privacy',stage:'session',reason});
assert.deepEqual(await events(risk),[{...outage,at:slot(1)},privacy(2,'unexpected-session'),
  privacy(4,'signup-mode'),privacy(5,'cache'),{environment:'beta',at:slot(6),event:'recovered'}]);
console.log('Offline alerts passed for consecutive failures, clock gaps, privacy, delivery retries and recovery.');
