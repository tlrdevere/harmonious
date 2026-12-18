// Local workerd cross-check of the built Worker. Wrangler supplies Miniflare.
// Outbound fetches end in this process. Identity and RPC bodies are fictional.
import {QUESTIONNAIRE_CATALOG_CAPABILITY} from '../dist/questionnaire-catalog.mjs';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {convertV4MiniflareOptions,Miniflare} from 'miniflare';
import {scaleFixture,levels} from '../tests/scale-fixture.mjs';
import {snapshotPages} from './measure-snapshot-pages.mjs';
import {bob,caps} from '../tests/facilitation-fixture.mjs';

const config=JSON.parse(await readFile('wrangler.jsonc','utf8'));
const script=await readFile(config.main,'utf8');
const origin='https://harmonious.example',backend='https://fixture.example';
const bindings={APP_ORIGIN:origin,SUPABASE_URL:backend,SUPABASE_PUBLISHABLE_KEY:'fixture-public',
  SUPABASE_SECRET_KEY:'fixture-server',SIGNUP_MODE:'public'};

async function inspector(mf){
  const url=await mf.getInspectorURL();
  url.protocol='http:';
  const targets=await (await fetch(new URL('/json/list',url))).json();
  const worker=targets.find(t=>t.id==='core:user:scale');
  const socket=new WebSocket(worker.webSocketDebuggerUrl);
  await once(socket,'open',{signal:AbortSignal.timeout(5000)});
  let id=0;
  async function heap(){
    const signal=AbortSignal.timeout(5000);
    socket.send(JSON.stringify({id:++id,method:'Runtime.getHeapUsage'}));
    for(;;){
      const [event]=await once(socket,'message',{signal});
      const reply=JSON.parse(event.data);
      if(reply.id===id)return reply.result.usedSize;
    }
  }
  return {heap,close:()=>socket.close()};
}

async function sample(db,store,participants,maps){
  // Prepare compact JSON once so the request time includes parsing in
  // workerd and the local bridge, excluding database query execution.
  const {snapshot,pages}=await snapshotPages(db,bob.id);
  const activity=JSON.stringify(await store.activitySnapshot(bob.id,false));
  const own=snapshot.records.find(r=>r.kind==='map'&&r.ownerId===bob.id);
  const changes=[{kind:'map',id:own.id,expectedRevision:own.revision,value:{...own.value,name:'Private notes'}}];
  const save=await snapshotPages(db,bob.id,changes);
  const stats={participants,maps,openPages:pages.length,savePages:save.pages.length};
  const expected=[...pages,...save.pages];
  let probe;
  async function outboundService(request){
    const url=new URL(request.url);
    assert.equal(url.origin,backend);
    switch(url.pathname){
      case '/auth/v1/user':return Response.json({id:bob.id,email:'bob@example.invalid',email_confirmed_at:own.value.updatedAt,user_metadata:{display_name:bob.name}});
      case '/rest/v1/rpc/harmonious_account_snapshot':{
        const next=expected.shift();
        assert.deepEqual(await request.json(),next.input);
        return new Response(next.body);
      }
      case '/rest/v1/rpc/harmonious_activity_snapshot':{
        const input=await request.json();
        assert.equal(input.p_actor,bob.id);
        assert.equal(input.p_open,false);
        return new Response(activity);
      }
      case '/rest/v1/rpc/harmonious_commit_independent':{
        stats.beforeCommitHeap=await probe.heap();
        const input=await request.json();
        assert.deepEqual(input.p_changes,changes);
        return Response.json(await store.commit(input.p_actor,input.p_generation,input.p_changes,true));
      }
      default:throw Error('Unexpected fixture request');
    }
  }
  const mf=new Miniflare(convertV4MiniflareOptions({cf:false,host:'127.0.0.1',inspectorHost:'127.0.0.1',
    inspectorPort:0,name:'scale',modules:true,script,compatibilityDate:config.compatibility_date,bindings,outboundService}));
  try{
    await mf.ready;
    probe=await inspector(mf);
    const headers={origin,cookie:'__Host-harmonious-access=fictional','content-type':'application/json',
      'X-Harmonious-Capabilities':caps+',map-deletion-v1,philosophy-v1,questionnaire-v1,large-library-v1,large-roster-v1,inquiry-checks-v1,scoped-records-v1,'+QUESTIONNAIRE_CATALOG_CAPABILITY};
    stats.startHeap=await probe.heap();
    for(const [name,path,method] of [['open','workspace','GET'],['activity','activity','GET'],['save','workspace','PUT']]){
      const start=performance.now();
      const response=await mf.dispatchFetch(origin+'/api/'+path,{method,headers,body:method==='PUT'?JSON.stringify({changes}):undefined});
      const data=await response.json();
      stats[name+'Ms']=Number((performance.now()-start).toFixed(1));
      stats[name+'Heap']=await probe.heap();
      assert.equal(response.status,200);
      if(name==='open')assert.deepEqual(data.workspace.maps.map(m=>m.id),[own.id]);
      if(name==='activity')assert.equal(data.items.length,0);
      if(name==='save')assert.deepEqual(Object.values(data.revisions),[own.revision+1]);
    }
    assert.equal(expected.length,0);
    console.log(JSON.stringify(stats));
  }finally{
    probe?.close();
    await mf.dispose();
  }
}

for(const [participants,maps] of levels){
  const {db,store}=await scaleFixture(participants,maps);
  try{await sample(db,store,participants,maps);}finally{await db.close();}
}
