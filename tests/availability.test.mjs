import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkPublicBeta} from '../scripts/check-public-beta.mjs';
import {betaOrigin} from '../scripts/beta-origin.mjs';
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
// Check the canonical public origin independently of a release candidate's
// assets. A wrong www destination, including a lost query, is a failure.
const alias='https://www.projectharmonious.app';
const destinations=[
  betaOrigin+'/',betaOrigin+'/beta-boot.mjs',betaOrigin+'/api/session',
  betaOrigin+'/api/workspace',alias+'/',alias+'/beta-boot.mjs?mode=check&source=www'
];
const simulate=async(index=-1,replacement=null)=>{
  const seen=[];
  const result=await checkPublicBeta(request=>{
    const n=seen.length;
    seen.push(request.url);
    assert.equal(request.method,'GET');
    assert.equal(request.redirect,n<3?'error':'manual');
    assert.equal(request.credentials,'omit');
    assert.equal(request.cache,'no-store');
    assert(!request.headers.has('authorization')&&!request.headers.has('cookie'));
    if(n===index)return replacement();
    if(n===2)return session({signup:{mode:'public'}});
    if(n===3)return new Response(null,{status:401,headers:{'cache-control':'no-store'}});
    if(n>=4)return Response.redirect(request.url.replace(alias,betaOrigin),n===4?301:308);
    return good[new URL(request.url).pathname]();
  });
  assert.deepEqual(seen,destinations.slice(0,index<0?6:index+1));
  assert(!JSON.stringify(result).includes(secret));
  return result;
};
assert.deepEqual(await simulate(),{ok:true});
for(const [index,mock,stage,reason] of [
  [2,()=>session({actor:{name:secret}}),'session','unexpected-session'],
  [3,()=>Response.json({personal:secret}),'workspace','access'],
  [3,()=>new Response(null,{status:401}),'workspace','cache'],
  [4,()=>new Response(null,{status:525}),'www','status'],
  [4,()=>Response.redirect('https://unrelated.example/'+secret,301),'www','destination'],
  [5,()=>Response.redirect(betaOrigin+'/beta-boot.mjs',301),'www-link','destination'],
  [5,()=>{throw new Error(secret);},'www-link','transport']
])assert.deepEqual(await simulate(index,mock),{ok:false,stage,reason});
const noNetwork=spawnSync(process.execPath,['scripts/check-public-beta.mjs'],{encoding:'utf8'});
assert.equal(noNetwork.status,1);
assert.equal(noNetwork.stdout,'');
assert.match(noNetwork.stderr,/--public/);
console.log('Offline availability rehearsal, expected signup mode, request limits, redacted outcomes and timeout handling passed.');
