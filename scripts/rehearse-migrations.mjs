// Local only. No connection arguments, migration overrides or persistent data.
// Measure a populated Worker 73 upgrade, a strict-save fallback on the upgraded
// schema and recovery into the sandbox's second (empty) database.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {addNode} from '../tests/accounts.test.mjs';
import {seedRecovery,verifyRecovery} from '../tests/recovery-fixture.mjs';
import {recoveryStore} from '../tests/recovery-store.mjs';
import {createBackupKey} from './backup-encryption.mjs';
import {captureBackup,checkedSnapshotStats,checkRestore,migrations,prepareDatabase} from './backup-database.mjs';
import {withRecoverySandbox} from './recovery-sandbox.mjs';

const baseline=22;
const ledgerRow=({version,name})=>`('${version}','${name}')`; // validated checkout filenames

// Add 70 private maps and 139 ideas to the 17-record recovery fixture.
// This matches the recorded Worker 73 row count, not its contents or load.
async function seedPrivateLibrary(store,actor){
  await accountWorkspace(store,actor);
  const changes=[];
  for(let route=1;route<=70;route++){
    const [,map]=initialAccountChanges(actor);
    map.value.name='Route '+route;
    const ws={maps:[map.value],ideas:[]};
    addNode(ws,actor,'Add transit shelters on route '+route);
    if(route>1)addNode(ws,actor,'Offer weekend service on route '+route);
    changes.push(map,...ws.ideas.map(value=>({kind:'idea',id:value.id,expectedRevision:0,value})));
  }
  await saveAccountChanges(store,actor.id,changes);
}

async function upgrade(db,changes,{schema,stats:original}){
  const results=[],applied=[...schema];
  assert.deepEqual(await checkedSnapshotStats(db,schema),original);
  for(const migration of changes){
    // The server clock includes BEGIN, DDL, index builds, the simulated
    // migration ledger and COMMIT. Exclude Docker and verification overhead.
    const ms=Number(await db.sql(`
      select extract(epoch from clock_timestamp()) as t0 \\gset
      begin;
      set local lock_timeout='5s';
      set local statement_timeout='60s';
      ${migration.sql}
      insert into supabase_migrations.schema_migrations values ${ledgerRow(migration)};
      commit;
      select round(1000*(extract(epoch from clock_timestamp())-:t0),3);
    `));
    assert(Number.isFinite(ms)&&ms>0);
    // Compare the original tables and column signature separately from
    // newly introduced tables, whose protection and emptiness also matter.
    applied.push(migration);
    assert.deepEqual(await checkedSnapshotStats(db,applied,schema),original,migration.name);
    const current=await checkedSnapshotStats(db,applied);
    for(const [name,table] of Object.entries(current.tables)){
      if(!Object.hasOwn(original.tables,name))assert.equal(table.rows,0,name);
    }
    results.push({name:migration.name,ms});
  }
  assert.equal(await db.sql(`select count(*) from supabase_migrations.schema_migrations;`),
    String(baseline+changes.length));
  return results;
}

// Model the Phase 1C fallback using current scoped reads and its original
// strict commit RPC. Keep the new schema in place and switch back again.
async function testFallback(store,{outsider:owner,bob}){
  const current={...store,snapshot:()=>assert.fail('Expected a scoped read')};
  const calls=[];
  const writer=independent=>({...current,commit:(id,generation,changes,requested)=>{
    assert.equal(requested,true);
    calls.push(independent);
    return store.commit(id,generation,changes,independent);
  }});
  const production=writer(true),fallback=writer(false);
  const batch=Array.from({length:100},()=>initialAccountChanges(owner)[1]);
  const [first]=batch;
  await saveAccountChanges(production,owner.id,batch);
  const rename={...first,expectedRevision:1,value:{...first.value,name:'Private after fallback'}};
  const edit={...rename,expectedRevision:2,value:{...rename.value,name:'Private after return'}};
  const check=async(reader,expected)=>{
    const {workspace}=await accountWorkspace(reader,owner);
    const owned=workspace.maps.filter(m=>m.ownerId===owner.id);
    assert.equal(owned.length,101);
    assert(owned.some(m=>m.id===first.id&&m.name===expected&&m.visibility==='private'));
    assert(!(await accountWorkspace(reader,bob)).workspace.maps.some(m=>m.ownerId===owner.id));
  };
  await check(fallback,first.value.name);
  await saveAccountChanges(fallback,owner.id,[rename]);
  await check(production,rename.value.name);
  await saveAccountChanges(production,owner.id,[edit]);
  await assert.rejects(()=>saveAccountChanges(fallback,owner.id,[rename]),{status:409});
  await check(fallback,edit.value.name);
  assert.deepEqual(calls,[true,false,true]);
  return {privateMaps:101,independentCommits:2,strictCommits:1,staleRejected:true};
}

async function rehearse(){
  const schema=await migrations(),pending=schema.slice(baseline),original=schema.slice(0,baseline);
  assert.equal(original.at(-1).name,'questionnaire_consent');
  assert(pending.some(m=>m.name==='independent_saves'));
  const scratch=await mkdtemp(join(tmpdir(),'harmonious-migration-drill-'));
  try{
    const directory=join(scratch,'archives'),keyFile=join(scratch,'drill.key');
    await mkdir(directory,{mode:0o700});
    await createBackupKey(keyFile);
    return await withRecoverySandbox(async sandbox=>{
      const {source,restored,startAuth,stopAuth,createUser}=sandbox;
      await startAuth(source);
      const actors={};
      for(const [role,name] of Object.entries({alice:'Alice',bob:'Bob',organizer:'Taylor',outsider:'Outside'}))
        actors[role]=await createUser(name);
      await stopAuth();
      await prepareDatabase(source,original);
      await source.sql(`create schema supabase_migrations;
        create table supabase_migrations.schema_migrations(version text primary key,name text);
        insert into supabase_migrations.schema_migrations values ${original.map(ledgerRow).join(',')};`);
      const legacy=recoveryStore(source,{legacy:true});
      await seedPrivateLibrary(legacy,actors.organizer);
      const expected=await seedRecovery(legacy,actors);
      const origin={source:'drill',label:'fictional'};
      const {backupFile,metadata}=await captureBackup({database:source,directory,keyFile,...origin});
      assert.equal(metadata.schema.length,baseline);
      assert.equal(metadata.stats.generation,String(expected.revision));
      assert.equal(metadata.stats.tables['public.harmonious_records'].rows,226);
      const timings=await upgrade(source,pending,metadata);
      const scoped=recoveryStore(source);
      await verifyRecovery(scoped,actors,expected);
      const fallback=await testFallback(scoped,actors);
      const start=performance.now();
      const recovery=await checkRestore({backupFile,keyFile,tempDir:scratch,...origin,sandbox});
      assert.equal(recovery.startedAt,metadata.startedAt);
      assert.equal(recovery.migrations,baseline);
      await startAuth(restored);
      await sandbox.verifyEmailCode(actors.alice);
      for(const actor of [actors.bob,actors.organizer,actors.outsider])await sandbox.verifyLogin(actor);
      await stopAuth();
      await verifyRecovery(recoveryStore(restored,{legacy:true}),actors,expected);
      return {recovery,restoreAndVerifyMs:Math.round(performance.now()-start),
        records:metadata.stats.tables['public.harmonious_records'].rows,
        generation:expected.revision,migrations:timings,fallback};
    });
  }finally{await rm(scratch,{recursive:true,force:true});}
}

if(import.meta.main){
  if(process.argv.length!==2){
    console.error('Usage: node scripts/rehearse-migrations.mjs');
    process.exitCode=2;
  }else try{
    console.log(JSON.stringify(await rehearse()));
  }catch{
    // Keep the mock credentials, user rows and process diagnostics private.
    console.error('Isolated migration rehearsal failed. No upgrade confirmed.');
    process.exitCode=1;
  }
}
