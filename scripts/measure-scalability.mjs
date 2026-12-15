// Opt in with node --expose-gc scripts/measure-scalability.mjs <map count>.
// Run one level per process so the large in-memory databases are never pooled.
import assert from 'node:assert/strict';
import {scaleFixture,levels} from '../tests/scale-fixture.mjs';
import {bob} from '../tests/facilitation-fixture.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';
import {exampleMap} from '../dist/data.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';

const level=levels.find(([,maps])=>maps===Number(process.argv[2]));
if(!level||!global.gc)throw Error('Run node --expose-gc scripts/measure-scalability.mjs with 101, 1000, 10000 or 100000.');
const maps=level[1],rounds=maps===100000?1:3;
const participants=process.argv.includes('--fixed')?10:level[0];
const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const round=n=>Number(n.toFixed(2));
const cpuMs=({user,system})=>(user+system)/1000;
async function measure(run){
  if(rounds>1)await run();
  const samples=[];
  for(let i=0;i<rounds;i++)samples.push(await run());
  return Object.fromEntries(Object.keys(samples[0]).map(key=>[
    key,round(samples.map(s=>s[key]).sort((a,b)=>a-b)[Math.floor(rounds/2)])
  ]));
}

// EXPLAIN of a function call hides nested scans. Read per-transaction table
// statistics on each side to count actual record visits inside the RPC.
async function queryStats(db,query,params=[]){
  const reads="select seq_tup_read+idx_tup_fetch as n from pg_stat_xact_user_tables where relname='harmonious_records'";
  return measure(async()=>db.transaction(async tx=>{
    const count=async()=>Number((await tx.query(reads)).rows[0].n);
    await tx.exec('savepoint trial');
    const before=await count();
    const plan=(await tx.query('explain (analyze,format json) '+query,params)).rows[0]['QUERY PLAN'][0];
    const recordReads=await count()-before;
    await tx.exec('rollback to trial');
    return {executionMs:plan['Execution Time'],recordReads};
  }));
}

// Time the real account functions. Subtract time inside PGlite and its result
// decoder to isolate application work. Heap samples include decoded records.
async function operation(store,run){
  return measure(async()=>{
    global.gc();
    const base=process.memoryUsage().heapUsed;
    let heap=0,rpcMs=0,rpcCpu=0;
    function sample(){heap=Math.max(heap,process.memoryUsage().heapUsed-base);}
    const measured={};
    for(const method of ['snapshot','activity','commit']){
      measured[method]=async(...args)=>{
        sample();
        const cpu=process.cpuUsage(),start=performance.now();
        const result=await store[method](...args);
        rpcMs+=performance.now()-start;
        rpcCpu+=cpuMs(process.cpuUsage(cpu));
        sample();
        return result;
      };
    }
    const cpu=process.cpuUsage(),start=performance.now();
    const result=await run(measured);
    const elapsed=performance.now()-start,appCpu=cpuMs(process.cpuUsage(cpu))-rpcCpu;
    sample();
    return {elapsedMs:elapsed,appMs:elapsed-rpcMs,appCpuMs:appCpu,heapBytes:heap,replyBytes:bytes(result)};
  });
}

// Diagnostic only. In this isolated fixture the generation stays fixed until
// the one measured save, with no facilitation or Activity data. If PGlite
// cannot aggregate the complete result, reassemble the same input in Node.
function diagnosticStore(db,store){
  const snapshot=()=>db.transaction(async tx=>{
    const {revision}=(await tx.query('select revision from public.harmonious_generation')).rows[0];
    const records=[];
    await tx.exec('declare sample cursor for select kind,id,owner_id as "ownerId",revision,content as value from public.harmonious_records order by kind,id');
    for(;;){
      const {rows}=await tx.query('fetch 1000 from sample');
      records.push(...rows);
      if(rows.length<1000)break;
    }
    return {revision,records,facilitationGrants:[],facilitationHistory:[],facilitationDrafts:[],facilitationOperations:[]};
  });
  return {snapshot,commit:store.commit,activity:async()=>({...await snapshot(),events:[],mutes:[]})};
}

const {db,store:database}=await scaleFixture(participants,maps);
let store=database;
try{
  const row={participants,maps,rounds};
  row.storageBytes=Number((await db.query("select pg_total_relation_size('public.harmonious_records') as n")).rows[0].n);
  try{
    row.workspaceSql=await queryStats(db,'select harmonious_snapshot()');
    row.activitySql=await queryStats(db,"select harmonious_activity($1,'snapshot','{}')",[bob.id]);
  }catch(error){
    if(error.code!=='53200'||maps!==100000)throw error;
    row.snapshotFailure={code:error.code,detail:error.detail};
    row.diagnosticOnly=true;
    store=diagnosticStore(db,database);
  }
  if(maps===101){
    const diagnostic=diagnosticStore(db,database);
    assert.deepEqual(await diagnostic.snapshot(),await database.snapshot());
    assert.deepEqual(await diagnostic.activity(),await database.activity(bob.id,'snapshot'));
  }
  let snapshot=await store.snapshot();
  assert.equal(snapshot.records.filter(r=>r.kind==='profile').length,participants);
  assert.equal(snapshot.records.filter(r=>r.kind==='map').length,maps);
  assert.equal(snapshot.records.filter(r=>r.kind==='idea').length,Math.floor(maps/10));
  row.records=snapshot.records.length;
  row.snapshotBytes=bytes(snapshot);
  const own=snapshot.records.find(r=>r.kind==='map'&&r.ownerId===bob.id);
  if(!row.diagnosticOnly){
    // EXPLAIN ANALYZE executes the actual write. Roll back each trial so
    // generation and record revisions stay identical across measurements.
    const commit=changes=>queryStats(db,'select harmonious_commit($1,$2,$3)',[bob.id,snapshot.revision,JSON.stringify(changes)]);
    const edit={kind:'map',id:own.id,expectedRevision:own.revision,value:{...structuredClone(own.value),name:'My example A'}};
    row.renameSql=await commit([edit]);
    const ws={ideas:[]};
    edit.value.nodes.push(exampleMap().find(n=>n.id==='s1'));
    synchronizeIdeas(ws,edit.value);
    const idea=ws.ideas[0];
    row.newNodeSql=await commit([edit,{kind:'idea',id:idea.id,expectedRevision:0,value:idea}]);
  }
  snapshot=null;
  row.activitySnapshotBytes=bytes(await store.activity(bob.id,'snapshot'));
  if(!row.diagnosticOnly){
    assert.equal(row.workspaceSql.recordReads,row.records);
    assert.equal(row.activitySql.recordReads,row.records);
  }
  row.open=await operation(store,async measured=>{
    const view=await accountWorkspace(measured,bob);
    assert.deepEqual(view.workspace.maps.map(m=>m.id),[own.id]);
    assert.equal(view.workspace.ideas.length,0);
    return view;
  });
  row.activity=await operation(store,async measured=>{
    const inbox=await handleActivity(measured,bob,'list');
    assert.equal(inbox.items.length,0);
    return inbox;
  });
  let expectedRevision=own.revision;
  row.save=await operation(store,async measured=>{
    const value={...own.value,name:expectedRevision%2?'My example A':'My example B'};
    const result=await saveAccountChanges(measured,bob.id,[{kind:'map',id:own.id,expectedRevision,value}]);
    assert.deepEqual(Object.values(result.revisions),[++expectedRevision]);
    return result;
  });
  // Ten visible, idle tabs, one hour per day, 30 days, every 30 seconds.
  const polls=10*60*2*30;
  row.requests=2*polls;
  const gb=(row.snapshotBytes+row.activitySnapshotBytes)*polls/1e9;
  row.uncompressedGB=round(gb);
  row.exampleProOverageUSD=round(Math.max(0,gb-250)*0.09);
  console.log(JSON.stringify(row));
}finally{
  await db.close();
}
