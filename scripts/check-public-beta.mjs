// Pre-upgrade public routing check. No dependency on the deployed asset
// revision, no cookies or sign-ins, no redirects followed. Only the CLI
// flag below enables the network. Do not print headers or response bodies.
import {betaOrigin} from './beta-origin.mjs';
import {checkAvailability} from './check-availability.mjs';

const alias='https://www.'+new URL(betaOrigin).hostname;
const sample='/beta-boot.mjs?mode=check&source=www';

export async function checkPublicBeta(send){
  const availability=await checkAvailability({origin:betaOrigin,expectedSignup:'public',send,timeoutMs:15000});
  if(!availability.ok)return availability;
  const checks=[
    ['workspace',betaOrigin+'/api/workspace',response=>{
      if(response.status!==401)return 'access';
      if(!response.headers.get('cache-control')?.split(',').some(s=>s.trim().toLowerCase()==='no-store'))return 'cache';
    }],
    ...['/',sample].map(path=>[path==='/'?'www':'www-link',alias+path,response=>{
      if(![301,308].includes(response.status))return 'status';
      if(response.headers.get('location')!==betaOrigin+path)return 'destination';
    }])
  ];
  for(const [stage,url,validate] of checks){
    try{
      const request=new Request(url,{method:'GET',redirect:'manual',credentials:'omit',
        cache:'no-store',signal:AbortSignal.timeout(10000)});
      const response=await send(request);
      const reason=response.redirected?'redirect':validate(response);
      await response.body?.cancel();
      if(reason)return {ok:false,stage,reason};
    }catch{return {ok:false,stage,reason:'transport'};}
  }
  return {ok:true};
}

if(import.meta.main){
  if(process.argv.length!==3||process.argv[2]!=='--public'){
    console.error('Use --public to check the signed-out Harmonious beta and www redirects.');
    process.exitCode=1;
  }else{
    const report=await checkPublicBeta(request=>fetch(request));
    console.log(JSON.stringify(report));
    if(!report.ok)process.exitCode=1;
  }
}
