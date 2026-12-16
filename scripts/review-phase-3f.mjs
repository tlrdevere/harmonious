// Local usability sessions only. Serve the same client and account rules as the
// development build, with fictional people and an in-memory store per browser.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {clientAssets} from './client-assets.mjs';
import {handleAccountAPI,startAccountComparison} from '../worker/account-api.mjs';
import {memoryStore,seedActor,edit,addNode} from '../tests/accounts.test.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire} from '../dist/questionnaire-model.mjs';
import {makeDiscussion} from '../dist/discussion.mjs';

const actor=name=>({id:crypto.randomUUID(),name});
const own=(ws,who)=>ws.maps.find(m=>m.ownerId===who.id);
const claim='Offer meeting times that work for people on evening shifts';
const starterAnswers={4:{rating:4},5:{rating:2},6:{rating:4},9:{rating:3}};

async function scenario(first){
  const store=memoryStore(),robin=actor('Robin'),maya=actor('Maya Chen'),noah=actor('Noah Reed');
  for(const who of [robin,maya,noah])await seedActor(store,who);
  // Same map title and point. Pick the right author without relying on order.
  async function world(who,note){
    let id;
    await edit(store,who,ws=>{
      const map=own(ws,who);id=map.id;map.name='My worldview';
      startQuestionnaire(map);
    });
    await edit(store,who,ws=>{
      const map=own(ws,who);
      submitQuestionnaire(map,{...starterAnswers,4:{rating:4,note}});
      synchronizeIdeas(ws,map);
    });
    await edit(store,who,ws=>{own(ws,who).visibility='shared';});
    return id;
  }
  const firstMap=await world(maya,'I think about people who work late shifts.');
  const secondMap=await world(noah,'I would start with a weekend pilot.');
  let reference;
  await edit(store,noah,ws=>{
    const map=createOwnedMap(ws,{ownerId:noah.id,name:'Library opening hours'});
    map.visibility='shared';
    const node={...own(ws,noah).nodes.find(n=>n.parent===null),id:crypto.randomUUID(),
      title:'Our library closes early on Sundays',parent:'status',kind:'position',structuralType:'nesting',
      confidence:null,summary:'The meeting room closes at four.'};
    map.nodes.push(node);synchronizeIdeas(ws,map);
    reference={type:'node',mapId:map.id,nodeId:node.id};
  });
  if(!first){
    let target;
    await edit(store,robin,ws=>{
      const map=own(ws,robin);map.name='Our neighborhood';map.visibility='shared';
      const node=addNode(ws,robin,claim);
      Object.assign(node,{parent:'action',kind:'position',summary:'Offer an afternoon session as well.',details:'',confidence:null});
      synchronizeIdeas(ws,map);target={type:'node',mapId:map.id,nodeId:node.id};
      const privateMap=createOwnedMap(ws,{ownerId:robin.id,name:'Work and care'});
      privateMap.visibility='private';
      const draft=createOwnedMap(ws,{ownerId:robin.id,name:'January reflections'});
      draft.visibility='private';
      saveQuestionnaireDraft(startQuestionnaire(draft),{1:{rating:2}});
    });
    for(const [who,id,body,citation] of [
      [maya,firstMap,'Would this work on Sundays?',reference],
      [noah,secondMap,'How would people choose the time?',null]
    ]){
      const {comparisonThread}=await startAccountComparison(store,robin.id,{aMapId:target.mapId,bMapId:id});
      await edit(store,who,ws=>{
        ws.discussions.push(makeDiscussion(ws,{kind:'interaction',comparisonId:comparisonThread.id,
          target,action:'request_explanation',body,interaction:{mode:'inquiry',options:[],reference:citation}},who.id));
      });
    }
  }
  return {store,auth:{identify:async()=>({actor:robin,cookies:[]})}};
}

const welcome=`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Harmonious · Practice session</title>
<style>body{margin:8vh auto;padding:0 20px;max-width:33rem;background:#faf9f5;color:#123831;font:1.1rem/1.5 system-ui}h1{font:2.4rem Georgia}button{font:inherit;background:#06594b;color:white;border:0;border-radius:10px;padding:12px 18px;margin:6px 0;cursor:pointer}button:focus-visible{outline:3px solid #b04825;outline-offset:3px}</style>
<main><h1>Harmonious practice session</h1>
<p>You’ll try Harmonious as Robin. All the people and maps here are fictional. Use made-up answers and leave personal details out.</p>
<p>Each choice starts a fresh session. Signing out ends it and clears your practice changes.</p>
<form method="post"><button formaction="/practice/returning">Returning visit</button>
<button formaction="/practice/first">First visit</button></form></main></html>`;

// No account login, admin routes, database connection or filesystem serving.
const routes=new Set(['/api/session','/api/workspace','/api/comparisons','/api/maps/delete',
  '/api/activity','/api/activity/read','/api/activity/mute','/api/activity/open']);
export async function startReview(port=0){
  const assets=await clientAssets(),sessions=new Map();
  const env={SUPABASE_URL:'https://example.invalid',SUPABASE_PUBLISHABLE_KEY:'fictional',
    SUPABASE_SECRET_KEY:'fictional',SIGNUP_MODE:'public'};
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const send=(code,body='',type='text/plain; charset=utf-8')=>{
      res.writeHead(code,{'Content-Type':type});res.end(body);
    };
    try{
      if(req.headers.host!==new URL(env.APP_ORIGIN).host)return send(403);
      const {pathname}=new URL(req.url,env.APP_ORIGIN);
      const key=req.headers.cookie?.match(/(?:^|;\s*)practice=([\da-f-]+)/)?.[1];
      const session=sessions.get(key);
      if(req.method==='POST'&&['/practice/first','/practice/returning','/api/auth/logout'].includes(pathname)){
        if(req.headers.origin!==env.APP_ORIGIN)return send(403);
        sessions.delete(key);
        if(pathname==='/api/auth/logout'){
          res.setHeader('Set-Cookie','practice=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
          return send(200,'{"signedIn":false}','application/json');
        }
        if(sessions.size>=12)return send(429,'End an earlier session or restart this local review.');
        const next=crypto.randomUUID();
        sessions.set(next,await scenario(pathname==='/practice/first'));
        res.setHeader('Set-Cookie','practice='+next+'; HttpOnly; SameSite=Strict; Path=/');
        res.setHeader('Location','/');return send(303);
      }
      if(req.method==='GET'){
        if(pathname==='/practice'||!session&&['/','/index.html'].includes(pathname))return send(200,welcome,'text/html; charset=utf-8');
        if(Object.hasOwn(assets,pathname))return send(200,assets[pathname].body,assets[pathname].type);
      }
      if(!session||!routes.has(pathname))return send(404);
      const init={method:req.method,headers:req.headers};
      if(req.method!=='GET')Object.assign(init,{body:req,duplex:'half'});
      const response=await handleAccountAPI(new Request(env.APP_ORIGIN+req.url,init),env,session);
      send(response.status,await response.text(),'application/json');
    }catch(error){console.error(error.message);send(500,'Could not open the practice session.');}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  env.APP_ORIGIN='http://127.0.0.1:'+server.address().port;
  return {origin:env.APP_ORIGIN,server};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {origin}=await startReview(Number(process.argv[2]||0));
  console.log('Open '+origin+' for a local fictional session. Stop the server to clear all sessions.');
}
