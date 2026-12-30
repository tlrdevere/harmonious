import {practiceAssets} from './fictional-spaces/render.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {clientAssets} from './client-assets.mjs';
// Staging reuses the same application without reading or replacing the beta artifact.
export async function cloudflareBundle({strictSaves=false}={}){
  if(typeof strictSaves!=='boolean')throw Error('Choose a boolean save mode.');
  const assets=await clientAssets();
  Object.assign(assets,await practiceAssets(assets));
  // Serialize binary icons compactly. Decode only a requested icon, never
  // a workspace response, and skip decoding entirely on HEAD.
  for(const asset of Object.values(assets)){
    if(Buffer.isBuffer(asset.body)){
      asset.body=asset.body.toString('base64');
      asset.base64=true;
    }
  }
  const entry=`import {handleAccountAPI} from './worker/account-api.mjs';\nconst betaAssets=${JSON.stringify(assets)};
export default {async fetch(request,env){
  const url=new URL(request.url);let response;
  if(url.pathname.startsWith('/api/'))response=await handleAccountAPI(request,env);
  else {const asset=betaAssets[url.pathname];if(!asset)response=new Response('Not found',{status:404});
    else if(!['GET','HEAD'].includes(request.method))response=new Response('Method not allowed',{status:405});
    else {
      const body=request.method==='HEAD'?null:asset.base64?Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0)):asset.body;
      response=new Response(body,{headers:{'content-type':asset.type,'cache-control':'no-cache'}});
    }}
  const headers=new Headers(response.headers);
  headers.set('x-content-type-options','nosniff');headers.set('referrer-policy','no-referrer');headers.set('x-frame-options','DENY');
  headers.set('content-security-policy',"default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if(url.protocol==='https:')headers.set('strict-transport-security','max-age=31536000');
  return new Response(response.body,{status:response.status,headers});
}};\n`;
  // Strict builds use the original transactional commit for every edit.
  // Never let a request or deployment binding select a database function.
  const define={'import.meta.harmoniousIndependentRPC':JSON.stringify(strictSaves?'harmonious_commit':null)};
  const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),sourcefile:'cloudflare-entry.mjs'},define,bundle:true,format:'esm',platform:'browser',target:'es2022',write:false});
  const output=result.outputFiles[0].text;
  execFileSync('node',['--check','--input-type=module'],{input:output});
  return output;
}
if(import.meta.main){
  const output=await cloudflareBundle();
  await mkdir('build/cloudflare',{recursive:true});
  await writeFile('build/cloudflare/worker.mjs',output);
  console.log('Independent Cloudflare Worker built with account APIs and all frontend assets.');
}
