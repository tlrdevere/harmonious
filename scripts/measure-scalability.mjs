// Opt in with node --expose-gc scripts/measure-scalability.mjs <map count>.
// Run one level per process so the large in-memory databases are never pooled.
import assert from 'node:assert/strict';
import {scaleFixture,levels} from '../tests/scale-fixture.mjs';
import {bob} from '../tests/facilitation-fixture.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {handleActivity} from '../worker/activity-api.mjs';
import {pageQuery,snapshotPages} from './measure-snapshot-pages.mjs';
import {exampleMap} from '../dist/data.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';

const level=levels.find(([,maps])=>maps===Number(process.argv[2]));
if(!level||!global.gc)throw Error('Run node --expose-gc scripts/measure-scalability.mjs with 101, 1000, 10000 or 100000.');
const maps=level[1],rounds=3;
// Keep the historical control bounded. The old 100k-map snapshot cannot
// be assembled by PGlite, so never substitute a reconstructed input.
const compare=maps<=1000||process.argv.includes('--legacy');
if(compare&&maps>10000)throw Error('The optional --legacy comparison supports up to 10,000 maps.');
const participants=process.argv.includes('--fixed')?10:level[0];
const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const round=n=>Number(n.toFixed(2));
const cpuMs=({user,system})=>(user+system)/1000;
async function measure(run){
  await run();
  const samples=[];
  for(let i=0;i<rounds;i++)samples.push(await run());
  return Object.fromEntries(Object.keys(samples[0]).map(key=>[
    key,round(samples.map(s=>s[key]).sort((a,b)=>a-b)[Math.floor(rounds/2)])
  ]));
}

// EXPLAIN of a function call hides nested scans. Read per-transaction table
// statistics on each side to count actual record visits inside the RPC.
async function queryStats(db,query,...calls){
  if(!calls.length)calls.push([]);
  const reads="select seq_tup_read+idx_tup_fetch as n from pg_stat_xact_user_tables where relname='harmonious_records'";
  return measure(async()=>db.transaction(async tx=>{
    const count=async()=>Number((await tx.query(reads)).rows[0].n);
    await tx.exec('savepoint trial');
    const before=await count();
    let executionMs=0;
    for(const params of calls){
      const plan=(await tx.query('explain (analyze,format json) '+query,params)).rows[0]['QUERY PLAN'][0];
      executionMs+=plan['Execution Time'];
    }
    const recordReads=await count()-before;
    await tx.exec('rollback to trial');
    return {executionMs,recordReads};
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
    const measured={activity:()=>assert.fail('Unexpected legacy Activity read')};
    for(const method of ['accountSnapshot','activitySnapshot','commit']){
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

// Measure the same actor and the same edit using both read paths. Supplying
// only the scoped methods prevents an accidental full read in the benchmark.
async function accountTimings(store,own){
  const open=await operation(store,async measured=>{
    const view=await accountWorkspace(measured,bob);
    assert.deepEqual(view.workspace.maps.map(m=>m.id),[own.id]);
    assert.equal(view.workspace.ideas.length,0);
    return view;
  });
  const activity=await operation(store,async measured=>{
    const inbox=await handleActivity(measured,bob,'list');
    assert.equal(inbox.items.length,0);
    return inbox;
  });
  let expectedRevision=own.revision;
  const save=await operation(store,async measured=>{
    const value={...own.value,name:expectedRevision%2?'My example A':'My example B'};
    const result=await saveAccountChanges(measured,bob.id,[{kind:'map',id:own.id,expectedRevision,value}]);
    assert.deepEqual(Object.values(result.revisions),[++expectedRevision]);
    return result;
  });
  return {open,activity,save};
}

const {db,store}=await scaleFixture(participants,maps);
try{
  const row={participants,maps,rounds};
  row.storageBytes=Number((await db.query("select pg_total_relation_size('public.harmonious_records') as n")).rows[0].n);
  const counts=await db.query('select kind,count(*)::int as n from public.harmonious_records group by kind');
  assert.deepEqual(Object.fromEntries(counts.rows.map(r=>[r.kind,r.n])),{profile:participants,map:maps,idea:Math.floor(maps/10)});
  row.records=counts.rows.reduce((n,r)=>n+r.n,0);

  async function accountStats(changes=[]){
    const {snapshot,pages,bytes}=await snapshotPages(db,bob.id,changes);
    const stats=await queryStats(db,pageQuery,...pages.map(page=>page.params));
    return {snapshot,bytes,sql:{pages:pages.length,...stats}};
  }
  const workspace=await accountStats(),{snapshot}=workspace;
  const [own]=snapshot.records.filter(r=>r.kind==='map');
  assert.equal(own.ownerId,bob.id);
  const people=new Set(snapshot.records.filter(r=>r.kind==='profile').map(r=>r.id));
  assert.equal(people.size,participants);
  assert.equal(snapshot.records.length,participants+1,'Only the roster and one private map should be loaded');
  row.scopedRecords=snapshot.records.length;
  row.snapshotBytes=workspace.bytes;
  row.activitySnapshotBytes=bytes(await store.activitySnapshot(bob.id,false));
  row.workspaceSql=workspace.sql;
  row.activitySql=await queryStats(db,'select harmonious_activity_snapshot($1,false)',[bob.id]);

  // EXPLAIN ANALYZE executes the actual write. Roll back each trial so
  // generation and record revisions stay identical across measurements.
  // Deliver a one-generation-old token as a separate control to measure
  // rechecking local dependencies while the edited records are unchanged.
  const commit=(changes,generation=snapshot.revision)=>queryStats(db,'select harmonious_commit_independent($1,$2,$3)',
    [bob.id,generation,JSON.stringify(changes)]);
  const edit={kind:'map',id:own.id,expectedRevision:own.revision,value:{...own.value,name:'My example A'}};
  const rename=await accountStats([edit]);
  row.saveSnapshotBytes=rename.bytes;
  row.saveReadSql=rename.sql;
  row.renameSql=await commit([edit]);
  row.concurrentRenameSql=await commit([edit],snapshot.revision-1);
  const ws={ideas:[]};
  edit.value.nodes=[...own.value.nodes,exampleMap().find(n=>n.id==='s1')];
  synchronizeIdeas(ws,edit.value);
  const idea=ws.ideas[0];
  const addition=[edit,{kind:'idea',id:idea.id,expectedRevision:0,value:idea}];
  row.newNodeReadSql=(await accountStats(addition)).sql;
  row.newNodeSql=await commit(addition);
  row.concurrentNewNodeSql=await commit(addition,snapshot.revision-1);
  // Use row visits, not clock time, to flag full scans in the large controls.
  // The planner can reasonably prefer a sequential scan on tiny fixtures.
  assert.equal(row.activitySql.recordReads,0,'An empty inbox should skip account records');
  if(maps>=1000)for(const key of ['workspaceSql','saveReadSql','renameSql','concurrentRenameSql','newNodeReadSql','newNodeSql','concurrentNewNodeSql']){
    assert(row[key].recordReads<row.records,key+' visited at least the entire records table');
  }

  if(compare){
    // Use the same migrated database. Restore Bob's revision after the
    // control so the scoped timings begin with the same values.
    const legacy={accountSnapshot:()=>store.snapshot(),activitySnapshot:()=>store.activity(bob.id,'snapshot'),activity:store.activity,
      commit:(actor,generation,batch)=>store.commit(actor,generation,batch)};
    assert.deepEqual(await accountWorkspace(legacy,bob),await accountWorkspace(store,bob));
    assert.deepEqual(await handleActivity(legacy,bob,'list'),await handleActivity(store,bob,'list'));
    row.legacy={
      snapshotBytes:bytes(await legacy.accountSnapshot()),activitySnapshotBytes:bytes(await legacy.activitySnapshot()),
      workspaceSql:await queryStats(db,'select harmonious_snapshot()'),
      activitySql:await queryStats(db,"select harmonious_activity($1,'snapshot','{}')",[bob.id])
    };
    await db.exec('begin');
    try{Object.assign(row.legacy,await accountTimings(legacy,own));}
    finally{await db.exec('rollback');}
  }
  Object.assign(row,await accountTimings(store,own));
  // Ten visible, idle tabs, one hour per day, 30 days, every 30 seconds.
  const polls=10*60*2*30;
  row.requests=2*polls;
  row.databaseRequests=(row.workspaceSql.pages+1)*polls;
  const gb=(row.snapshotBytes+row.activitySnapshotBytes)*polls/1e9;
  row.uncompressedGB=round(gb);
  row.exampleProOverageUSD=round(Math.max(0,gb-250)*0.09);
  console.log(JSON.stringify(row));
}finally{
  await db.close();
}
