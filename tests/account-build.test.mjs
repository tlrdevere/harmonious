import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {clientFiles,clientAssets} from '../scripts/client-assets.mjs';
import {fontStylesheet} from '../scripts/embed-fonts.mjs';
import worker from '../build/cloudflare/worker.mjs';
import {checkPublicBeta} from '../scripts/check-public-beta.mjs';
import {betaOrigin} from '../scripts/beta-origin.mjs';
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
const portableAssets=await clientAssets({accounts:false}),standalone=portableAssets['/'].body;
assert(!standalone.includes('account-locked'));
const aboutResponse=await get('/about'),about=await aboutResponse.text();
assert.equal(aboutResponse.status,200);
assert.equal(aboutResponse.headers.get('content-type'),'text/html; charset=utf-8');
assert(!about.includes('<script')&&!about.includes('<!-- public footer -->'));
assert(!Object.hasOwn(portableAssets,'/about'));
assert(!standalone.includes('site-footer'));
for(const page of [html,about]){
  assert.equal(page.match(/<footer class="site-footer">/g)?.length,1);
  assert(page.includes('href="https://projectharmonious.substack.com/"'));
  assert(page.includes('href="https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md"'));
  assert(page.includes('<link rel="icon" type="image/png" href="/harmonious-180.png">'));
}
const aboutHead=await worker.fetch(new Request(origin+'/about',{method:'HEAD'}),{});
assert.equal(aboutHead.status,200);
assert.equal(aboutHead.body,null);
assert.equal((await worker.fetch(new Request(origin+'/about',{method:'POST'}),{})).status,405);
assert(!standalone.includes('rel="manifest"')&&!standalone.includes('apple-touch-icon'));
assert(html.includes('<link rel="manifest" href="/harmonious.webmanifest">'));
assert(html.includes('<link rel="apple-touch-icon" sizes="180x180" href="/harmonious-180.png">'));
const manifestResponse=await get('/harmonious.webmanifest'),manifest=await manifestResponse.json();
assert.equal(manifestResponse.headers.get('content-type'),'application/manifest+json; charset=utf-8');
for(const field of ['id','start_url','scope'])assert.equal(manifest[field],'/');
assert.equal(manifest.name,'Harmonious');
assert.equal(manifest.display,'standalone');
assert(html.includes(`<meta name="theme-color" content="${manifest.theme_color}">`));
assert.deepEqual(manifest.icons,[
  {src:'/harmonious-192.png',sizes:'192x192',type:'image/png'},
  {src:'/harmonious-512.png',sizes:'512x512',type:'image/png'},
  {src:'/harmonious-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}
]);
for(const size of [180,192,512]){
  const path=`/harmonious-${size}.png`,response=await get(path);
  assert.equal(response.headers.get('content-type'),'image/png');
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16),size);
  assert.equal(bytes.readUInt32BE(20),size);
}
for(const path of ['/harmonious.webmanifest','/harmonious-180.png','/harmonious-192.png','/harmonious-512.png']){
  assert(!Object.hasOwn(portableAssets,path));
  const head=await worker.fetch(new Request(origin+path,{method:'HEAD'}),{});
  checkHeaders(head,path);
  assert.equal(head.status,200);
  assert.equal(head.body,null);
  assert.equal((await worker.fetch(new Request(origin+path,{method:'POST'}),env)).status,405);
}
const shared=styles(standalone);
assert.equal(shared[0],'fonts.css');
assert.equal(shared.at(-1),'design.css');
assert(!shared.includes('home.css'));
assert.deepEqual(styles(html),[...shared.slice(0,-1),'accounts.css','activity.css','design.css','home.css','guest-workspace.css','guest-export.css','people-to-think-with.css','home-story.css']);
const fonts=await get('/fonts.css');
assert.equal(fonts.headers.get('content-type'),'text/css; charset=utf-8');
assert.equal((await fonts.text()).replaceAll('\r\n','\n'),await fontStylesheet(),'Run node scripts/embed-fonts.mjs after changing fonts or licenses.');
assert(htmlResponse.headers.get('content-security-policy').includes("script-src 'self'"));assert.equal(htmlResponse.headers.get('x-frame-options'),'DENY');
for(const [path,asset] of Object.entries(await clientAssets())){
 const response=await get(path);assert.equal(response.status,200,path);
 const bytes=Buffer.from(await response.arrayBuffer());
 assert(bytes.equals(Buffer.from(asset.body)),path+' must match the current source');
 assert(!bytes.includes('sb_secret_never_in_a_response'));
 if(!Buffer.isBuffer(asset.body))for(const match of asset.body.matchAll(/from ['"]\.\/([^'"]+)['"]/g)){
  assert(clientFiles.includes(match[1]),`${path} imports a missing module: ${match[1]}`);
 }
}
assert.equal((await get('/api/workspace')).status,401);assert.equal((await (await get('/api/session')).json()).actor,null);assert.equal((await get('/.dev.vars')).status,404);assert.equal((await get('/.openai/hosting.json')).status,404);
assert.equal((await get('/api/activity')).status,401);
for(const path of ['/api/activity/open','/api/activity/read','/api/activity/mute','/api/auth/code']){
 const response=await worker.fetch(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'}),env);
 checkHeaders(response,path);
 assert.equal(response.status,path==='/api/auth/code'?400:401,path);
}
// Check the signed-out preflight against the packaged app in memory. Only the
// www redirect comes from the edge, so simulate that rule separately.
const publicEnv={...env,APP_ORIGIN:betaOrigin,SIGNUP_MODE:'public'};
delete publicEnv.BETA_INVITE_EMAILS;
const publicPaths=[];
const preflight=await checkPublicBeta(request=>{
 const url=new URL(request.url);
 if(url.origin===betaOrigin){
  publicPaths.push(url.pathname);
  return worker.fetch(request,publicEnv);
 }
 assert.equal(url.origin,'https://www.'+new URL(betaOrigin).hostname);
 return Response.redirect(betaOrigin+url.pathname+url.search,301);
});
assert.deepEqual(preflight,{ok:true});
assert.deepEqual(publicPaths,['/','/beta-boot.mjs','/api/session','/api/workspace']);
const unconfigured=await worker.fetch(new Request(origin+'/api/session'),{});assert.equal(unconfigured.status,503);
checkHeaders(unconfigured,'/api/session');
const source=await readFile('build/cloudflare/worker.mjs','utf8');assert(!source.includes('appgprj_'),'Independent build has no Sites identity');
console.log('Independent Worker routing, complete module graph, account gate, private configuration, and response headers passed.');
