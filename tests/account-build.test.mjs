import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {clientFiles,clientAssets} from '../scripts/client-assets.mjs';
import {fontStylesheet} from '../scripts/embed-fonts.mjs';
import worker from '../build/cloudflare/worker.mjs';
const origin='https://harmonious.example',env={APP_ORIGIN:origin,SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_never_in_a_response',BETA_INVITE_EMAILS:'alice@example.test'};
// Check the assembled release on assets, errors and signed-out responses.
// Compare source lists independently of directive order.
function checkHeaders(response,path){
 const headers=response.headers;
 for(const [name,value] of Object.entries({
   'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY',
   'strict-transport-security':'max-age=31536000'
 }))assert.equal(headers.get(name),value,path+' '+name);
 const policy={};
 for(const directive of headers.get('content-security-policy').split(';')){
   if(!directive.trim())continue;
   const [name,...sources]=directive.trim().split(/\s+/);
   assert(!Object.hasOwn(policy,name),path+' duplicate CSP directive');
   policy[name]=sources.sort();
 }
 const self=["'self'"],none=["'none'"],challenge=[...self,'https://challenges.cloudflare.com'];
 assert.deepEqual(policy,{
   'default-src':self,'script-src':challenge,'style-src':[...self,"'unsafe-inline'"],'img-src':[...self,'data:'],
   'font-src':['data:'],'connect-src':challenge,'frame-src':['https://challenges.cloudflare.com'],'object-src':none,'base-uri':none,
   'frame-ancestors':none,'form-action':self
 },path);
 if(path.startsWith('/api/'))assert.equal(headers.get('cache-control'),'no-store',path);
}
const get=async path=>{
 const response=await worker.fetch(new Request(origin+path),env);
 checkHeaders(response,path);
 return response;
};
const htmlResponse=await get('/'),html=await htmlResponse.text();assert.equal(htmlResponse.status,200);assert(html.includes('beta-boot.mjs'));assert(html.includes('accounts.css'));assert(!html.includes('sb_secret_never_in_a_response'));
assert(html.includes('Overall comparisons'));assert(html.includes('comparison-back'));
const styles=body=>[...body.matchAll(/<link rel="stylesheet" href="\.\/([^"]+)">/g)].map(m=>m[1]);
assert(html.includes('<body class="accounts account-locked"><main id="account-gate"'));
const standalone=(await clientAssets({accounts:false}))['/'].body;
assert(!standalone.includes('account-locked'));
const shared=styles(standalone);
assert.equal(shared[0],'fonts.css');
assert.equal(shared.at(-1),'design.css');
assert(!shared.includes('home.css'));
assert.deepEqual(styles(html),[...shared.slice(0,-1),'accounts.css','activity.css','design.css','home.css']);
const fonts=await get('/fonts.css');
assert.equal(fonts.headers.get('content-type'),'text/css; charset=utf-8');
assert.equal((await fonts.text()).replaceAll('\r\n','\n'),await fontStylesheet(),'Run node scripts/embed-fonts.mjs after changing fonts or licenses.');
assert(htmlResponse.headers.get('content-security-policy').includes("script-src 'self'"));assert.equal(htmlResponse.headers.get('x-frame-options'),'DENY');
for(const [path,asset] of Object.entries(await clientAssets())){const response=await get(path);assert.equal(response.status,200,path);const body=await response.text();assert.equal(body,asset.body,path+' must match the current source');for(const match of body.matchAll(/from ['"]\.\/([^'"]+)['"]/g))assert(clientFiles.includes(match[1]),`${path} imports a missing module: ${match[1]}`);assert(!body.includes('sb_secret_never_in_a_response'));}
assert.equal((await get('/api/workspace')).status,401);assert.equal((await (await get('/api/session')).json()).actor,null);assert.equal((await get('/.dev.vars')).status,404);assert.equal((await get('/.openai/hosting.json')).status,404);
assert.equal((await get('/api/activity')).status,401);
for(const path of ['/api/activity/open','/api/activity/read','/api/activity/mute','/api/auth/code']){
 const response=await worker.fetch(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'}),env);
 checkHeaders(response,path);
 assert.equal(response.status,path==='/api/auth/code'?400:401,path);
}
const unconfigured=await worker.fetch(new Request(origin+'/api/session'),{});assert.equal(unconfigured.status,503);
checkHeaders(unconfigured,'/api/session');
const source=await readFile('build/cloudflare/worker.mjs','utf8');assert(!source.includes('appgprj_'),'Independent build has no Sites identity');
console.log('Independent Worker routing, complete module graph, account gate, private configuration, and response headers passed.');
