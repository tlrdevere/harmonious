import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';
import {communityFixture} from './community-fixture.mjs';

// Phase 5A has no community UI. Two documents on the same origin use the same
// session cookie. Resolve the destination from each tab on every request.
const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const {db,env,store,dual,oak,river}=await communityFixture();
const token=crypto.randomUUID();
const auth=new AccountAuth(env,async(url,{headers})=>{
  assert.equal(new URL(url).pathname,'/auth/v1/user');
  assert.equal(headers.authorization,'Bearer '+token);
  return Response.json({id:dual.id,email:'sam@example.test',email_confirmed_at:new Date().toISOString()});
});
const server=createServer(async(req,res)=>{
  try{
    if(!req.url.startsWith('/api/')){
      res.writeHead(200,{'content-type':'text/html'});
      return res.end('<!doctype html><title>Community test</title>');
    }
    let body='';
    for await(const chunk of req)body+=chunk;
    const request=new Request(new URL(req.url,env.APP_ORIGIN),{method:req.method,headers:req.headers,body:body||undefined});
    const result=await handleAccountAPI(request,env,{auth,store});
    res.writeHead(result.status,Object.fromEntries(result.headers));
    res.end(await result.text());
  }catch(error){
    res.writeHead(500,{'content-type':'application/json'});
    res.end(JSON.stringify({error:error.message}));
  }
});

async function request(tab,body=null,expected=200){
  const result=await tab.evaluate(async input=>{
    const headers={'X-Harmonious-Capabilities':'community-maps-v1','Content-Type':'application/json'};
    const response=await fetch('/api/communities'+location.pathname+'/maps',{
      method:input?'PUT':'GET',headers,body:input?JSON.stringify(input):undefined
    });
    return {status:response.status,cache:response.headers.get('cache-control'),data:await response.json()};
  },body);
  assert.equal(result.status,expected,JSON.stringify(result.data));
  assert.equal(result.cache,'no-store');
  return result.data;
}
const write=({membershipId,permissionRevision},...changes)=>({membershipId,permissionRevision,changes});
// Even a repeated creation key must refer to different records in each space.
const requestId=crypto.randomUUID();
const create=title=>({action:'create',requestId,name:'My worldview',nodes:[{frame:'status',title}]});
const share=map=>({action:'share',mapId:map.id,expectedRevision:map.revision});

let browser;
try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  env.APP_ORIGIN='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,channel:process.env.HARMONIOUS_BROWSER||'chromium'});
  const context=await browser.newContext();
  await context.addCookies([{name:auth.cookieNames()[0],value:token,url:env.APP_ORIGIN,httpOnly:true,sameSite:'Lax'}]);
  const [a,b]=await Promise.all([context.newPage(),context.newPage()]);
  await Promise.all([a.goto(env.APP_ORIGIN+'/'+oak),b.goto(env.APP_ORIGIN+'/'+river)]);
  const readBoth=()=>Promise.all([request(a),request(b)]);
  const [left,right]=await readBoth();
  assert.equal(left.communityId,oak);
  assert.equal(right.communityId,river);
  assert.notEqual(left.membershipId,right.membershipId);
  const [oakSave,riverSave]=await Promise.all([
    request(a,write(left,create('Oak streets need shade.'))),
    request(b,write(right,create('River trails need signs.')))
  ]);
  const [oakMap]=oakSave.changes,[riverMap]=riverSave.changes;
  assert.notEqual(oakMap.id,riverMap.id);
  const [oakView,riverView]=await readBoth();
  const checkMap=(view,own,title,foreign,otherTitle)=>{
    const map=view.maps.find(m=>m.id===own.id);
    assert.equal(map.name,'My worldview');
    assert.equal(map.nodes[0].title,title);
    assert.equal(map.visibility,'private');
    assert(!JSON.stringify(view).includes(foreign.id));
    assert(!JSON.stringify(view).includes(otherTitle));
  };
  checkMap(oakView,oakMap,'Oak streets need shade.',riverMap,'River trails need signs.');
  checkMap(riverView,riverMap,'River trails need signs.',oakMap,'Oak streets need shade.');

  // A valid first operation followed by a foreign map must leave both maps
  // private. A stale tab must also fail if it reuses the other membership.
  await request(a,write(oakView,share(oakMap),share(riverMap)),404);
  await request(b,write(oakView,share(riverMap)),404);
  await Promise.all([a.reload(),b.reload()]);
  assert.deepEqual(await readBoth(),[oakView,riverView]);

  await request(b,write(riverView,share(riverMap)));
  const [afterOak,afterRiver]=await readBoth();
  assert.deepEqual(afterOak,oakView);
  assert.equal(afterRiver.maps.find(m=>m.id===riverMap.id).visibility,'shared');

  // Membership administration is outside 5A. End Oak access in the fixture
  // while both tabs are open and then try sharing from the stale tab.
  await db.exec('reset role');
  try{
    const ended=await db.query('update harmonious_community_memberships set ended_at=now() where id=$1 and community_id=$2 and account_id=$3',
      [left.membershipId,oak,dual.id]);
    assert.equal(ended.affectedRows,1);
  }finally{await db.exec('set role service_role');}
  await request(a,write(oakView,share(oakMap)),404);
  await request(a,null,404);
  assert.deepEqual(await request(b),afterRiver);
  const stored=await db.query('select visibility,revision from harmonious_community_maps where id=$1',[oakMap.id]);
  assert.deepEqual(stored.rows,[{visibility:'private',revision:oakMap.revision}]);
  await context.clearCookies();
  await Promise.all([request(a,null,401),request(b,null,401)]);
  console.log('Two community tabs kept same-name maps separate, rejected mixed saves and shared a single session.');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await db.close();
}
