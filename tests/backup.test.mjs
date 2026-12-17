import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {copyFile,mkdtemp,mkdir,readdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {captureBackup,migrations,validateManifest} from '../scripts/backup-database.mjs';
import {createBackupKey,verifyBackup} from '../scripts/backup-encryption.mjs';
import {operatorConnection,runBackup} from '../scripts/backup.mjs';
import {runJob} from '../scripts/backup-job.mjs';

const schema=await migrations();
const tables=['records','generation','activity_events','activity_recipients','activity_mutes','facilitation_audit',
  'facilitation_operations','facilitation_grants','facilitation_drafts'].map(t=>'public.harmonious_'+t);
const events='public.harmonious_community_events',mutes='public.harmonious_community_mutes';
const communityTables=['public.harmonious_communities','public.harmonious_community_memberships','public.harmonious_community_maps'];
const audit='public.harmonious_community_audit';
const workspace='public.harmonious_community_records';
const settings='public.harmonious_community_questionnaires';
const cutoffs='public.harmonious_community_cutoffs';
const pending=['public.harmonious_community_invitations','public.harmonious_community_transfers'];
const excluded=['public.harmonious_reports',...pending,cutoffs];
function model(applied){
  const current=[...tables];
  const counters=tables.filter(t=>t.endsWith('_events')||t.endsWith('_audit'));
  if(applied.some(m=>m.name==='member_blocks'))current.push('public.harmonious_blocks');
  if(applied.some(m=>m.name==='community_maps'))current.push(...communityTables);
  const membership=applied.some(m=>m.name==='community_membership');
  if(membership)current.push(audit);
  if(applied.some(m=>m.name==='community_workspace'))current.push(workspace);
  if(applied.some(m=>m.name==='community_questionnaire'))current.push(settings);
  if(applied.some(m=>m.name==='community_conversations')){
    current.push(events,mutes);
    counters.push(events);
  }
  const all=[...current,'auth.users','auth.identities'];
  if(applied.some(m=>m.name==='member_reports'))current.push('public.harmonious_reports');
  if(membership)current.push(...pending);
  if(applied.some(m=>m.name==='community_safety'))current.push(cutoffs);
  return {server:'170011',snapshot:'00000003-0000001B-1',authSupported:true,
    objects:[...current,...counters.map(t=>t+'_id_seq')],
    migrationLog:applied.map(({version,name})=>({version,name})),
    stats:{generation:'91',columns:'1'.repeat(64),tables:Object.fromEntries(all.map(t=>[t,{rows:1,sha256:'0'.repeat(64)}])),
      sequences:Object.fromEntries(counters.map(t=>[t,{valid:true,called:true,last:'89'}]))}};
}
const state=model(schema.slice(0,22)),latest=model(schema);
const source='operator',label='a'.repeat(20);
const meta={format:'harmonious-postgres-v1',scope:'harmonious+auth-users-identities',source,label,
  startedAt:new Date().toISOString(),server:state.server,schema,stats:latest.stats};
for(let end=22;end<=schema.length;end++){
  const prefix=schema.slice(0,end),{stats}=model(prefix);
  assert.deepEqual(await validateManifest({...meta,schema:prefix,stats},{source,label}),prefix);
}
// A snapshot from the current schema must cover safety and community records. Older
// recovery points must never grow new tables when opened in this checkout.
await assert.rejects(validateManifest({...meta,stats:state.stats},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,schema:schema.slice(0,22)},{source,label}),/inventory/);
const beforeCommunities=schema.slice(0,schema.findIndex(m=>m.name==='community_maps'));
await assert.rejects(validateManifest({...meta,stats:model(beforeCommunities).stats},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,schema:beforeCommunities},{source,label}),/inventory/);
const beforeMembership=schema.slice(0,schema.findIndex(m=>m.name==='community_membership'));
assert.equal(beforeMembership.length,32);
await assert.rejects(validateManifest({...meta,stats:model(beforeMembership).stats},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,schema:beforeMembership},{source,label}),/inventory/);
const beforeWorkspace=schema.slice(0,schema.findIndex(m=>m.name==='community_workspace'));
assert.equal(beforeWorkspace.length,33);
await assert.rejects(validateManifest({...meta,stats:model(beforeWorkspace).stats},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,schema:beforeWorkspace},{source,label}),/inventory/);
const beforeQuestionnaire=schema.slice(0,schema.findIndex(m=>m.name==='community_questionnaire'));
assert.equal(beforeQuestionnaire.length,34);
await assert.rejects(validateManifest({...meta,stats:model(beforeQuestionnaire).stats},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,schema:beforeQuestionnaire},{source,label}),/inventory/);
const beforeConversations=schema.slice(0,schema.findIndex(m=>m.name==='community_conversations'));
assert.equal(beforeConversations.length,35);
const previousStats=model(beforeConversations).stats;
await assert.rejects(validateManifest({...meta,stats:previousStats},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,schema:beforeConversations},{source,label}),/inventory/);
await assert.rejects(validateManifest({...meta,stats:{...latest.stats,sequences:previousStats.sequences}},{source,label}),/sequence inventory/);
await assert.rejects(validateManifest({...meta,schema:beforeConversations,
  stats:{...previousStats,sequences:latest.stats.sequences}},{source,label}),/sequence inventory/);
const beforeSafety=schema.slice(0,schema.findIndex(m=>m.name==='community_safety'));
assert.equal(beforeSafety.length,36);
// The new contact cutoff table is required on the server, but the rows
// are only meaningful alongside invitations, which are never restored.
assert(!model(beforeSafety).objects.includes(cutoffs));
assert(latest.objects.includes(cutoffs));
for(const table of excluded){
  const stats=structuredClone(latest.stats);
  stats.tables[table]={rows:1,sha256:'0'.repeat(64)};
  await assert.rejects(validateManifest({...meta,stats},{source,label}),/inventory/);
}
for(const changed of [{source:'drill'},{label:'other'},{schema:schema.slice(0,21)},{schema:schema.toReversed()},
  {schema:[{...schema[0],sql:'select 1;'},...schema.slice(1)]},{server:'160004'},{stats:{...state.stats,tables:{}}}]){
  await assert.rejects(validateManifest({...meta,...changed},{source,label}));
}
if(process.getuid){
  const root=await mkdtemp(join(tmpdir(),'test-harmonious-backup-'));
  const directory=join(root,'archive'),keyFile=join(root,'key');
  try{
    await mkdir(directory,{mode:0o700});
    await createBackupKey(keyFile);
    let dumps=0;
    function capture(change={},exit=0){
      const database={spawn([bin,...args]){
        assert(args.includes('--no-password'));
        if(bin==='psql'){
          const {stats,...row}={...state,...change};
          return spawn(process.execPath,['-e',`
            let sql='';
            process.stdin.on('data',chunk=>{
              sql+=chunk;
              if(!sql.trimEnd().endsWith(');'))return;
              if(!sql.includes('pg_export_snapshot()')||!sql.includes('read only'))process.exit(1);
              if(!sql.includes('rows_to_hash'))return console.log(JSON.stringify(${JSON.stringify(row)}));
              const data=${JSON.stringify(stats)};
              if(sql.includes('rollback;'))process.exit(1);
              for(const table of ${JSON.stringify(['public.harmonious_blocks',...communityTables,audit,workspace,settings,events,mutes,...excluded])}){
                if(sql.includes('from '+table+' r)')!==Object.hasOwn(data.tables,table))process.exit(1);
              }
              if(sql.includes('from ${events}_id_seq')!==Object.hasOwn(data.sequences,'${events}'))process.exit(1);
              console.log(JSON.stringify(data));
            }).on('end',()=>process.exitCode=sql.includes('rollback;')?0:1);
          `]);
        }
        assert.equal(bin,'pg_dump');
        assert(args.includes('--snapshot='+state.snapshot));
        assert(args.includes('--data-only'));
        assert.deepEqual(args.filter(a=>a.startsWith('--table=')).map(a=>a.slice(8)).sort(),
          [...(change.objects||state.objects),'auth.users','auth.identities'].filter(t=>!excluded.includes(t)).sort());
        dumps++;
        return spawn(process.execPath,['-e',`console.error('private row');console.log('dummy data');process.exitCode=${exit}`]);
      }};
      return captureBackup({directory,keyFile,database,source,label});
    }
    for(const change of [{authSupported:false},{migrationLog:[...state.migrationLog,{name:'unknown'}]},
      {objects:[...state.objects,'public.harmonious_attachments']},{snapshot:'bad argument'},
      {objects:latest.objects},{migrationLog:latest.migrationLog},{...latest,stats:state.stats},
      ...[...excluded,workspace,settings,events,mutes,events+'_id_seq'].map(table=>({...latest,objects:latest.objects.filter(t=>t!==table)}))]){
      await assert.rejects(capture(change));
    }
    assert.equal(dumps,0);
    await assert.rejects(capture({},1),/^Error: PostgreSQL dump failed\.$/);
    assert.deepEqual(await readdir(directory),[]);
    const migrationLog=structuredClone(state.migrationLog);
    migrationLog[0].version='20260101000000';
    const backup=await capture({migrationLog});
    const verified=await verifyBackup({backupFile:backup.backupFile,keyFile});
    assert.equal(verified.metadata.schema[0].version,migrationLog[0].version);
    assert.equal(verified.metadata.schema.length,22);
    assert.equal(dumps,2);
    const privateDir=join(root,'keys'),key=join(privateDir,'test.backup.key');
    await mkdir(privateDir,{mode:0o700});
    const env={HARMONIOUS_BACKUP_DIR:directory,HARMONIOUS_BACKUP_PROJECT:label,HARMONIOUS_BACKUP_KEY_FILE:key};
    await assert.rejects(runBackup(['init-key'],{...env,HARMONIOUS_BACKUP_KEY_FILE:join(directory,'unsafe')}));
    await assert.rejects(runBackup(['init-key'],{...env,HARMONIOUS_BACKUP_DIR:process.cwd()}));
    await assert.rejects(runBackup(['restore-check','../other.hbk'],env));
    await assert.rejects(runBackup(['drill','--target','arbitrary'],env));
    await runBackup(['init-key'],env);
    await assert.rejects(runBackup(['init-key'],env));
    await assert.rejects(runBackup(['status'],env)); // wrong key
    const file=(await readdir(directory))[0];
    const pg={PGPORT:'5432',PGDATABASE:'postgres',PGHOST:'db.'+label+'.supabase.co',PGUSER:'backup',
      PGSSLMODE:'verify-full',PGSSLROOTCERT:join(root,'ca'),PGPASSFILE:join(root,'.pgpass'),
      PGPASSWORD:'ignored',PGSERVICE:'ignored',PGOPTIONS:'ignored'};
    await writeFile(pg.PGSSLROOTCERT,'dummy');
    await writeFile(pg.PGPASSFILE,'dummy',{mode:0o600});
    const config=await operatorConnection(pg,label,directory);
    assert.match(config.PGOPTIONS,/default_transaction_read_only=on/);
    assert.equal(config.PGPASSWORD,undefined);
    assert.equal(config.PGSERVICE,undefined);
    const pool={PGHOST:'aws-0-us-east-1.pooler.supabase.com',PGUSER:'backup.'+label};
    await operatorConnection({...pg,...pool},label,directory);
    for(const other of [{PGPORT:'6543'},{PGSSLMODE:'prefer'},{PGHOST:'db.other.supabase.co'},
      {...pool,PGUSER:'backup.other'},{PGDATABASE:'override'},{PGUSER:'wrong.user'}]){
      await assert.rejects(operatorConnection({...pg,...other},label,directory));
    }
    const operator={...env,HARMONIOUS_BACKUP_KEY_FILE:join(privateDir,'original')};
    await copyFile(keyFile,operator.HARMONIOUS_BACKUP_KEY_FILE);
    assert.equal((await runBackup(['status'],operator)).backups,1);
    assert.equal((await runBackup(['verify',file],operator)).migrations,22);
    // Replay the fictional capture receipt through real archive verification.
    const receipt={file,startedAt:backup.metadata.startedAt,bytes:backup.bytes};
    const manual={checkMount:async()=>true,backup:(args,settings)=>
      args[0]==='create'?receipt:runBackup(args,settings)};
    assert.deepEqual(await runJob('manual',operator,manual),{job:'manual',...receipt,verified:true});
    await assert.rejects(runJob('manual',env,manual),/archive readback/); // wrong key
    assert.deepEqual((await runBackup(['retention'],operator)).keep,[file]);
    await assert.rejects(runBackup(['status'],{...operator,HARMONIOUS_BACKUP_PROJECT:'b'.repeat(20)}));
    await assert.rejects(runBackup(['restore-check',file],{...operator,HARMONIOUS_RESTORE_TEMP:directory}));
    const renamed='harmonious-1999-01-01T00-00-00-000Z-0123abcd.hbk';
    await copyFile(backup.backupFile,join(directory,renamed));
    await assert.rejects(runBackup(['verify',renamed],operator),/Recovery point/);
    for(const prefix of [beforeMembership,beforeWorkspace,beforeQuestionnaire,beforeConversations,beforeSafety]){
      const previous=await capture(model(prefix));
      const earlier=await verifyBackup({backupFile:previous.backupFile,keyFile});
      assert.deepEqual(earlier.metadata.stats.tables,model(prefix).stats.tables);
      assert.deepEqual(earlier.metadata.stats.sequences,model(prefix).stats.sequences);
    }
    const upgraded=await capture(latest);
    const checked=await verifyBackup({backupFile:upgraded.backupFile,keyFile});
    assert.deepEqual(checked.metadata.stats.tables,latest.stats.tables);
    assert.deepEqual(checked.metadata.stats.sequences,latest.stats.sequences);
    for(const table of [...communityTables,audit,workspace,settings,events,mutes])assert(checked.metadata.stats.tables[table]);
    assert(checked.metadata.stats.tables['public.harmonious_blocks']);
    for(const table of excluded)assert(!checked.metadata.stats.tables[table]);
  }finally{await rm(root,{recursive:true,force:true});}
}
console.log('Backup scope, consistent snapshot, migration compatibility and failed dump handling passed.');
