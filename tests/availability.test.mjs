import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkAvailability} from '../scripts/check-availability.mjs';

// Run the command against the real shell and signed-out API in memory.
const script=fileURLToPath(new URL('../scripts/check-availability.mjs',import.meta.url));
const run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:10000});
const ok=run();
assert.equal(ok.status,0);
assert.deepEqual(JSON.parse(ok.stdout),{offline:true,ok:true});
const secret='confidential-fixture@example.invalid';
const rejected=run(secret);
assert.equal(rejected.status,1);
assert.deepEqual(JSON.parse(rejected.stdout),{offline:true,ok:false,stage:'setup',reason:'arguments'});
assert.equal(rejected.stderr,'');

const origin='https://trial.example',options={origin,expectedSignup:'invite'};
const anonymous={actor:null,canManageTestAccounts:false,configured:true,signup:{mode:'invite'}};
const session=(values={},cache='no-store')=>Response.json({...anonymous,...values},{headers:{'cache-control':cache}});
const page=(content,type='text/html')=>new Response(content,{headers:{'content-type':type,'cache-control':'no-store'}});
const good={
  '/':()=>page('<link href="./accounts.css"><script src="./beta-boot.mjs"></script>'),
  '/beta-boot.mjs':()=>page("globalThis.HARMONIOUS_ACCOUNTS=true;await import('./app.mjs');",'text/javascript; charset=utf-8'),
  '/api/session':()=>session()
};
const paths=[];
const send=request=>{
  const {pathname}=new URL(request.url);
  paths.push(pathname);
  assert.equal(request.url,origin+pathname);
  assert.equal(request.method,'GET');
  assert.equal(request.credentials,'omit');
  assert.equal(request.redirect,'error');
  assert.equal(request.cache,'no-store');
  assert.equal(request.headers.has('cookie')||request.headers.has('authorization'),false);
  return good[pathname]();
};
assert.deepEqual(await checkAvailability({...options,send}),{ok:true});
assert.deepEqual(paths,Object.keys(good));

const replace=(path,reply)=>request=>request.url===origin+path?reply(request):send(request);
const probe=(path,reply,overrides)=>checkAvailability({...options,send:replace(path,reply),...overrides});
const publicSignup=()=>session({signup:{mode:'public'}});
assert.deepEqual(await probe('/api/session',publicSignup,{expectedSignup:'public'}),{ok:true});
for(const override of [{origin:'http://trial.example'},{origin:origin+'/path'},{origin:origin+'?name='+secret},
  {origin:'https://user:password@trial.example'},{origin:'null'},{expectedSignup:'any'},{timeoutMs:0}]){
  let attempted=false;
  const result=await checkAvailability({...options,...override,send:()=>{attempted=true;}});
  assert.deepEqual(result,{ok:false,stage:'setup',reason:'configuration'});
  assert(!attempted);
}
for(const [path,stage,reply,reason] of [
  ['/','home',()=>Response.redirect(origin+'/other'),'http'],
  ['/','home',()=>page('<html>Maintenance</html>'),'shell'],
  ['/','home',()=>{throw Error(secret);},'transport'],
  ['/beta-boot.mjs','bootstrap',()=>page('<html>Missing</html>'),'format'],
  ['/beta-boot.mjs','bootstrap',()=>page('','text/javascript'),'module'],
  ['/api/session','session',()=>new Response(secret,{status:503}),'http'],
  ['/api/session','session',()=>page(secret,'application/json'),'format'],
  ['/api/session','session',()=>session({},'public'),'cache'],
  ['/api/session','session',()=>session({configured:false}),'configuration'],
  ['/api/session','session',()=>session({actor:{name:secret}}),'unexpected-session'],
  ['/api/session','session',()=>session({canManageTestAccounts:true}),'unexpected-session'],
  ['/api/session','session',()=>session({data:secret.repeat(300)}),'size'],
  ['/api/session','session',publicSignup,'signup-mode']
])assert.deepEqual(await probe(path,reply),{ok:false,stage,reason});

// Cover a hanging transport and a response whose body never completes.
for(const pending of [()=>new Promise(()=>{}),()=>page(new ReadableStream(),'text/html')]){
  let signal;
  const result=await probe('/',request=>{signal=request.signal;return pending();},{timeoutMs:25});
  assert.deepEqual(result,{ok:false,stage:'home',reason:'timeout'});
  assert(signal.aborted);
}
console.log('Offline availability rehearsal, expected signup mode, request limits, redacted outcomes and timeout handling passed.');
