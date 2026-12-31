// Local only. No connection arguments, migration overrides or persistent data.
// Measure a populated Worker 73 upgrade and a strict-save fallback. Unless
// --upgrade-only is set, also test backup, restore and fictional sign-ins.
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
const participants={alice:'Alice',bob:'Bob',organizer:'Taylor',outsider:'Outside'};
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

async function seedBaseline(source,original,actors){
  await prepareDatabase(source,original);
  await source.sql(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key,name text);
    insert into supabase_migrations.schema_migrations values ${original.map(ledgerRow).join(',')};`);
  const legacy=recoveryStore(source,{legacy:true});
  await seedPrivateLibrary(legacy,actors.organizer);
  return seedRecovery(legacy,actors);
}

async function verifyUpgrade(source,pending,metadata,actors,expected){
  assert.equal(metadata.schema.length,baseline);
  assert.equal(metadata.stats.generation,String(expected.revision));
  const records=metadata.stats.tables['public.harmonious_records'].rows;
  assert.equal(records,226);
  const timings=await upgrade(source,pending,metadata);
  const scoped=recoveryStore(source);
  await verifyRecovery(scoped,actors,expected);
  const fallback=await testFallback(scoped,actors);
  return {records,generation:expected.revision,migrations:timings,fallback};
}

// Phase 5G checks the migration and fallback without starting Auth, creating
// user credentials or exporting data. Stub only the identity rows used by the
// database. This mode makes no claim about recovery or real sign-in.
async function upgradeOnly(original,pending){
  return withRecoverySandbox(async ({source})=>{
    const version=await source.sql('show server_version;');
    assert.match(version,/^17\./);
    const actors=Object.fromEntries(Object.entries(participants).map(([role,name])=>
      [role,{id:crypto.randomUUID(),name}]));
    await source.sql(`create schema auth;
      create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);
      create table auth.identities(id uuid primary key,user_id uuid references auth.users);
      insert into auth.users(id) values ${Object.values(actors).map(a=>`('${a.id}')`).join(',')};
      insert into auth.identities(id,user_id) select gen_random_uuid(),id from auth.users;`);
    const expected=await seedBaseline(source,original,actors);
    const stats=await checkedSnapshotStats(source,original);
    const result=await verifyUpgrade(source,pending,{schema:original,stats},actors,expected);
    return {mode:'upgrade-only',version,baseline,through:baseline+pending.length,...result};
  });
}

async function rehearse(onlyUpgrade){
  const schema=await migrations(),pending=schema.slice(baseline),original=schema.slice(0,baseline);
  assert.equal(original.at(-1).name,'questionnaire_consent');
  assert(pending.some(m=>m.name==='independent_saves'));
  if(onlyUpgrade){
    assert.equal(schema[36]?.name,'community_safety');
    assert.equal(schema[37]?.name,'questionnaire_versions');
    assert.equal(schema[38]?.name,'inquiry_checks');
    assert.equal(schema[39]?.name,'community_private_saves');
    assert.equal(schema[40]?.name,'community_test_members');
    return upgradeOnly(original,pending);
  }
  const scratch=await mkdtemp(join(tmpdir(),'harmonious-migration-drill-'));
  try{
    const directory=join(scratch,'archives'),keyFile=join(scratch,'drill.key');
    await mkdir(directory,{mode:0o700});
    await createBackupKey(keyFile);
    return await withRecoverySandbox(async sandbox=>{
      const {source,restored,startAuth,stopAuth,createUser}=sandbox;
      await startAuth(source);
      const actors={};
      for(const [role,name] of Object.entries(participants))
        actors[role]=await createUser(name);
      await stopAuth();
      const expected=await seedBaseline(source,original,actors);
      const origin={source:'drill',label:'fictional'};
      const {backupFile,metadata}=await captureBackup({database:source,directory,keyFile,...origin});
      const result=await verifyUpgrade(source,pending,metadata,actors,expected);
      const start=performance.now();
      const recovery=await checkRestore({backupFile,keyFile,tempDir:scratch,...origin,sandbox});
      assert.equal(recovery.startedAt,metadata.startedAt);
      assert.equal(recovery.migrations,baseline);
      await startAuth(restored);
      await sandbox.verifyEmailCode(actors.alice);
      for(const actor of [actors.bob,actors.organizer,actors.outsider])await sandbox.verifyLogin(actor);
      await stopAuth();
      await verifyRecovery(recoveryStore(restored,{legacy:true}),actors,expected);
      return {recovery,restoreAndVerifyMs:Math.round(performance.now()-start),...result};
    });
  }finally{await rm(scratch,{recursive:true,force:true});}
}

if(import.meta.main){
  const onlyUpgrade=process.argv.length===3&&process.argv[2]==='--upgrade-only';
  if(process.argv.length!==2&&!onlyUpgrade){
    console.error('Usage: node scripts/rehearse-migrations.mjs [--upgrade-only]');
    process.exitCode=2;
  }else try{
    console.log(JSON.stringify(await rehearse(onlyUpgrade)));
  }catch{
    // Keep the mock credentials, user rows and process diagnostics private.
    console.error('Isolated migration rehearsal failed. No upgrade confirmed.');
    process.exitCode=1;
  }
}
