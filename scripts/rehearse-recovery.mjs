// The only inputs to this exercise are the reviewed local migrations and
// newly generated test identities. Never pass a PostgreSQL connection here.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {accountWorkspace,deleteAccountMap,saveAccountChanges} from '../worker/account-api.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {addNode} from '../tests/accounts.test.mjs';
import {recoveryStore} from '../tests/recovery-store.mjs';
import {seedRecovery,verifyRecovery} from '../tests/recovery-fixture.mjs';
import {createBackupKey} from './backup-encryption.mjs';
import {backupStatus} from './backup-status.mjs';
import {migrations,prepareDatabase,captureBackup,validateManifest,checkRestore} from './backup-database.mjs';
import {withRecoverySandbox} from './recovery-sandbox.mjs';

// Model just one private, unlinked idea. Only copy the reviewed text, with
// fresh identifiers. This is intentionally not a general-purpose importer.
async function privateMap(store,owner,name,title){
  const [,map]=initialAccountChanges(owner);
  map.value.name=name;
  const ws={maps:[map.value],ideas:[]};
  addNode(ws,owner,title);
  await saveAccountChanges(store,owner.id,[map,...ws.ideas.map(value=>({kind:'idea',id:value.id,expectedRevision:0,value}))]);
  return map.id;
}
async function recoverOneMap(store,recovered,actors,id,laterId){
  const owner=actors.outsider;
  const before=await store.snapshot();
  assert(before.records.some(r=>r.id===id&&r.value.deletedAt));
  const {workspace}=await accountWorkspace(recovered,owner);
  const map=workspace.maps.find(m=>m.id===id);
  assert.equal(map.ownerId,owner.id);
  assert.equal(map.visibility,'private');
  const title=map.nodes.find(n=>n.parent!==null).title;
  assert.equal(title,'A new bus shelter');
  const copy=await privateMap(store,owner,map.name+' (recovered)',title);
  assert.notEqual(id,copy);
  const after=await store.snapshot();
  const old=new Set(before.records.map(r=>r.id));
  assert.deepEqual(after.records.filter(r=>old.has(r.id)),before.records);
  const current=(await accountWorkspace(store,owner)).workspace;
  assert(current.maps.some(m=>m.id===laterId&&m.nodes.some(n=>n.title==='Newer work')));
  assert(current.maps.some(m=>m.id===copy&&m.visibility==='private'&&m.nodes.some(n=>n.title===title)));
  assert(!(await accountWorkspace(store,actors.bob)).workspace.maps.some(m=>m.id===copy));
}

export async function runDrill({legacy=false}={}){
  const schema=(await migrations()).slice(0,legacy?22:undefined);
  const dir=await mkdtemp(join(tmpdir(),'harmonious-rehearsal-'));
  try{
    const directory=join(dir,'backups'),keyFile=join(dir,'drill.key');
    const origin={source:'drill',label:'fictional'};
    await mkdir(directory,{mode:0o700});
    await createBackupKey(keyFile);
    return await withRecoverySandbox(async sandbox=>{
      const {source,restored,startAuth,createUser,verifyLogin,stopAuth}=sandbox;
      await startAuth(source);
      const actors={};
      for(const [role,name] of Object.entries({alice:'Alice',bob:'Bob',organizer:'Taylor',outsider:'Outside'})){
        actors[role]=await createUser(name);
        await verifyLogin(actors[role]);
      }
      await stopAuth();
      await prepareDatabase(source,schema);
      await source.sql(`create schema supabase_migrations;
        create table supabase_migrations.schema_migrations(version text primary key,name text);
        insert into supabase_migrations.schema_migrations values
        ${schema.map(m=>`('${m.version}','${m.name}')`).join(',')};`);
      const store=recoveryStore(source,{legacy}),owner=actors.outsider;
      await accountWorkspace(store,owner);
      const id=await privateMap(store,owner,'Shelters','A new bus shelter');
      const expected=await seedRecovery(store,actors,{withSafety:!legacy});
      let laterId;
      const start=performance.now();
      const {backupFile,bytes}=await captureBackup({database:source,directory,keyFile,...origin,afterSnapshot:async()=>{
        await deleteAccountMap(store,owner,{id,expectedRevision:1});
        laterId=await privateMap(store,owner,'After the snapshot','Newer work');
      }});
      const {startedAt}=await backupStatus({directory,keyFile,source:origin.source,
        validateMetadata:meta=>validateManifest(meta,origin)});
      const restoreStart=performance.now();
      const verified=await checkRestore({backupFile,keyFile,tempDir:dir,...origin,sandbox});
      assert.equal(startedAt,verified.startedAt);
      await startAuth(restored);
      await sandbox.verifyEmailCode(actors.bob);
      for(const actor of [actors.alice,actors.organizer,actors.outsider])await verifyLogin(actor);
      await stopAuth();
      const isolated=recoveryStore(restored,{legacy});
      await verifyRecovery(isolated,actors,expected);
      const copyStart=performance.now();
      await recoverOneMap(store,isolated,actors,id,laterId);
      return {...verified,bytes,passwordSignIns:3,emailCodeSignIns:1,generation:expected.revision,
        ...(expected.blockedPair&&{twoWayBlockVerified:true,reportsExcluded:true,adminInspectionVerified:true}),
        backupMs:Math.round(restoreStart-start),
        restoreAndVerifyMs:Math.round(copyStart-restoreStart),selectiveRecoveryMs:Math.round(performance.now()-copyStart)};
    });
  }finally{await rm(dir,{recursive:true,force:true});}
}
