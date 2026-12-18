import {pathToFileURL} from 'node:url';
import {clientAssets} from '../scripts/client-assets.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';

// Both presentations exercise the released client and the account API.
// Intercept every request, serving only a disposable memory store.
export async function dialogueBrowser(store){
  const {chromium}=await import(pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT));
  const assets=await clientAssets(),errors=[],writes=[];
  const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'fixture-public',SUPABASE_SECRET_KEY:'fixture-server',SIGNUP_MODE:'public'};
  const browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'msedge'});
  const visit=async(actor,width=1300)=>{
    const page=await browser.newPage({viewport:{width,height:width<700?760:940},reducedMotion:'reduce',isMobile:width<700,hasTouch:width<700});
    const auth={identify:async()=>({actor,cookies:[]})};
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==env.APP_ORIGIN)return route.abort();
      if(!url.pathname.startsWith('/api/')){
        const asset=assets[url.pathname];
        return asset?route.fulfill({body:asset.body,contentType:asset.type}):route.fulfill({status:404});
      }
      const response=await handleAccountAPI(new Request(url,{method:req.method(),headers:req.headers(),body:req.postDataBuffer()}),env,{store,auth});
      if(!response.ok)errors.push([url.pathname,response.status]);
      if(url.pathname==='/api/workspace'&&req.method()==='PUT')writes.push(...req.postDataJSON().changes);
      await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
    });
    return page;
  };
  return {visit,browser,env,errors,writes};
}
