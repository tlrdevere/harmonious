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
const counters=tables.filter(t=>t.endsWith('_events')||t.endsWith('_audit'));
const all=[...tables,'auth.users','auth.identities'];
const state={server:'170011',snapshot:'00000003-0000001B-1',authSupported:true,
  objects:[...tables,...counters.map(t=>t+'_id_seq')],
  migrationLog:schema.slice(0,22).map(({version,name})=>({version,name})),
  stats:{generation:'91',columns:'1'.repeat(64),tables:Object.fromEntries(all.map(t=>[t,{rows:1,sha256:'0'.repeat(64)}])),
    sequences:Object.fromEntries(counters.map(t=>[t,{valid:true,called:true,last:'89'}]))}};
const source='operator',label='a'.repeat(20);
const meta={format:'harmonious-postgres-v1',scope:'harmonious+auth-users-identities',source,label,
  startedAt:new Date().toISOString(),server:state.server,schema,stats:state.stats};
assert.deepEqual(await validateManifest(meta,{source,label}),schema);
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
          const row=JSON.stringify({...state,...change});
          return spawn(process.execPath,['-e',`
            let sql='';
            process.stdin.on('data',chunk=>{
              sql+=chunk;
              if(sql.trimEnd().endsWith(');')&&sql.includes('pg_export_snapshot()')&&sql.includes('read only'))
                console.log(${JSON.stringify(row)});
            }).on('end',()=>process.exitCode=sql.includes('rollback;')?0:1);
          `]);
        }
        assert.equal(bin,'pg_dump');
        assert(args.includes('--snapshot='+state.snapshot));
        assert(args.includes('--data-only'));
        assert.deepEqual(args.filter(a=>a.startsWith('--table=')).map(a=>a.slice(8)).sort(),
          [...state.objects,'auth.users','auth.identities'].sort());
        dumps++;
        return spawn(process.execPath,['-e',`console.error('private row');console.log('dummy data');process.exitCode=${exit}`]);
      }};
      return captureBackup({directory,keyFile,database,source,label});
    }
    for(const change of [{authSupported:false},{migrationLog:[...state.migrationLog,{name:'unknown'}]},
      {objects:[...state.objects,'public.harmonious_attachments']},{snapshot:'bad argument'}]){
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
  }finally{await rm(root,{recursive:true,force:true});}
}
console.log('Backup scope, consistent snapshot, migration compatibility and failed dump handling passed.');
