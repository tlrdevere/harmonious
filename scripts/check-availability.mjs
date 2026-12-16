import {pathToFileURL} from 'node:url';
import {clientAssets} from './client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';

// No target, credentials or network transport by default. A future operator
// can supply a fetch-compatible transport for an approved HTTPS origin.
const checks=[
  {stage:'home',path:'/',type:'text/html',limit:128*1024},
  {stage:'bootstrap',path:'/beta-boot.mjs',type:'text/javascript',limit:8192},
  {stage:'session',path:'/api/session',type:'application/json',limit:4096}
];

async function checkResponse(response,{stage,type,limit},expectedSignup){
  if(response.redirected||response.status!==200)return 'http';
  if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==type||!response.body)return 'format';
  if(stage==='session'&&!response.headers.get('cache-control')?.split(',').some(v=>v.trim().toLowerCase()==='no-store'))return 'cache';
  const decoder=new TextDecoder();
  let bytes=0,body='';
  for await(const chunk of response.body){
    bytes+=chunk.byteLength;
    if(bytes>limit)return 'size';
    body+=decoder.decode(chunk,{stream:true});
  }
  body+=decoder.decode();
  if(stage==='home')return body.includes('src="./beta-boot.mjs"')&&body.includes('accounts.css')?null:'shell';
  if(stage==='bootstrap')return body.includes('HARMONIOUS_ACCOUNTS=true')&&body.includes('./app.mjs')?null:'module';
  let session;
  try{session=JSON.parse(body);}catch{return 'format';}
  if(session?.configured!==true)return 'configuration';
  if(session.actor!==null||session.canManageTestAccounts!==false)return 'unexpected-session';
  return session.signup?.mode===expectedSignup?null:'signup-mode';
}

export async function checkAvailability({origin,expectedSignup,send,timeoutMs=5000}){
  if(!URL.canParse(origin)||new URL(origin).origin!==origin||!origin.startsWith('https://')||
     !['invite','public'].includes(expectedSignup)||typeof send!=='function'||
     !Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)
    return {ok:false,stage:'setup',reason:'configuration'};
  const controller=new AbortController();
  let timer;
  // One deadline covers response headers and body reads across all three GETs.
  const deadline=new Promise(resolve=>{
    timer=setTimeout(()=>{resolve('timeout');controller.abort();},timeoutMs);
  });
  try{
    for(const check of checks){
      const {stage,path}=check;
      const request=new Request(origin+path,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
      try{
        const probe=Promise.resolve(send(request)).then(response=>checkResponse(response,check,expectedSignup));
        const reason=await Promise.race([probe,deadline]);
        if(reason)return {ok:false,stage,reason};
      }catch{return {ok:false,stage,reason:'transport'};}
    }
    return {ok:true};
  }finally{
    clearTimeout(timer);
    controller.abort();
  }
}

// Route the existing public endpoints in memory. No network fallback, even
// if the API starts requiring an identity or database call in the future.
async function rehearse(){
  const assets=await clientAssets();
  const origin='https://rehearsal.example';
  const env={APP_ORIGIN:origin,SUPABASE_URL:'https://example.invalid',SUPABASE_PUBLISHABLE_KEY:'fixture',
    SUPABASE_SECRET_KEY:'fixture',SIGNUP_MODE:'invite',BETA_INVITE_EMAILS:'tester@example.invalid'};
  const auth=new AccountAuth(env,()=>{throw Error('Offline rehearsal');});
  return checkAvailability({origin,expectedSignup:'invite',send:request=>{
    const path=new URL(request.url).pathname;
    if(path==='/api/session')return handleAccountAPI(request,env,{auth,store:{}});
    const asset=assets[path];
    return asset?new Response(asset.body,{headers:{'content-type':asset.type}}):new Response(null,{status:404});
  }});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=process.argv.length===2?await rehearse().catch(()=>({ok:false,stage:'setup',reason:'fixture'}))
    :{ok:false,stage:'setup',reason:'arguments'};
  console.log(JSON.stringify({offline:true,...result}));
  if(!result.ok)process.exitCode=1;
}
