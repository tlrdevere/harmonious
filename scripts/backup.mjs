// Operator CLI. No database targets are accepted by restore or rehearsal.
import {spawn} from 'node:child_process';
import {lstat,realpath,readdir} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureBackup,checkRestore,validateManifest} from './backup-database.mjs';
import {createBackupKey,verifyBackup} from './backup-encryption.mjs';
import {backupStatus,backupTime,retentionPlan} from './backup-status.mjs';
import {withRecoverySandbox} from './recovery-sandbox.mjs';

const usage=`node scripts/backup.mjs drill [--worker-73]
node scripts/backup.mjs init-key | create | status | retention
node scripts/backup.mjs verify FILENAME.hbk | restore-check FILENAME.hbk
See docs/recovery.md for access, storage and environment requirements.`;
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const inside=(file,dir)=>file===dir||file.startsWith(dir+sep);
class SetupError extends Error{}
function requireSetting(ok,message){
  if(!ok)throw new SetupError(message);
}
async function privateDirectory(path){
  requireSetting(isAbsolute(path||''),'Use absolute paths outside the checkout.');
  const stats=await lstat(path);
  const dir=await realpath(path);
  requireSetting(stats.isDirectory()&&stats.uid===process.getuid()&&(stats.mode&0o777)===0o700&&
    !inside(dir,root),'Use separate private directories owned by this operator (0700) outside the checkout.');
  return dir;
}

export async function operatorConnection(env,label,directory){
  const {PGHOST,PGPORT,PGUSER,PGDATABASE,PGPASSFILE,PGSSLMODE,PGSSLROOTCERT,PATH}=env;
  const direct=PGHOST==='db.'+label+'.supabase.co'&&/^[a-z_][a-z0-9_]*$/.test(PGUSER||'');
  const pooled=/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(PGHOST)
    &&/^[a-z_][a-z0-9_]*\.[a-z0-9]+$/.test(PGUSER)&&PGUSER.endsWith('.'+label);
  requireSetting((direct||pooled)&&PGPORT==='5432'&&PGDATABASE==='postgres'&&PGSSLMODE==='verify-full'&&
    isAbsolute(PGSSLROOTCERT||'')&&isAbsolute(PGPASSFILE||''),
    'Check the project reference, direct or session connection, CA and password file settings.');
  const file=await lstat(PGPASSFILE),path=await realpath(PGPASSFILE);
  requireSetting(file.isFile()&&file.uid===process.getuid()&&[0o400,0o600].includes(file.mode&0o777)
    &&!inside(path,root)&&!inside(path,directory),'Use a private operator password file outside the checkout and backup directory.');
  requireSetting((await lstat(PGSSLROOTCERT)).isFile(),'Use a trusted CA file.');
  // Drop ambient libpq overrides (including PGSERVICE, PGPASSWORD and PGOPTIONS).
  return {PATH,PGHOST,PGPORT,PGUSER,PGDATABASE,PGPASSFILE,PGSSLMODE,PGSSLROOTCERT,
    PGCONNECT_TIMEOUT:'15',PGGSSENCMODE:'disable',PGAPPNAME:'harmonious-backup',
    PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=900000'};
}

export async function runBackup(args,env=process.env){
  const [action,name]=args;
  if(!action||action==='--help')return usage;
  requireSetting(typeof process.getuid==='function','Use a POSIX operator host.');
  if(action==='drill'){
    requireSetting(args.length===1||(args.length===2&&name==='--worker-73'),usage);
    const {runDrill}=await import('./rehearse-recovery.mjs');
    return runDrill({legacy:!!name});
  }
  const one=['verify','restore-check'].includes(action);
  requireSetting(one?args.length===2:['init-key','create','status','retention'].includes(action)&&args.length===1,usage);
  const directory=await privateDirectory(env.HARMONIOUS_BACKUP_DIR);
  const key=env.HARMONIOUS_BACKUP_KEY_FILE;
  requireSetting(isAbsolute(key||''),'Set an absolute HARMONIOUS_BACKUP_KEY_FILE.');
  const keyDir=await privateDirectory(dirname(key));
  requireSetting(!inside(keyDir,directory)&&!inside(directory,keyDir),'Keep keys and backups in separate directories.');
  const keyFile=join(keyDir,basename(key));
  if(action==='init-key'){
    await createBackupKey(keyFile);
    return {keyCreated:true};
  }
  const label=env.HARMONIOUS_BACKUP_PROJECT;
  requireSetting(/^[a-z0-9]{20}$/.test(label||''),'Set HARMONIOUS_BACKUP_PROJECT to the expected Supabase project reference.');
  const origin={source:'operator',label};
  if(action==='create'){
    const connection=await operatorConnection(env,label,directory);
    const database={spawn:([command,...args])=>spawn(command,args,{env:connection})};
    const {backupFile,metadata,bytes}=await captureBackup({database,directory,keyFile,...origin});
    return {file:basename(backupFile),startedAt:metadata.startedAt,bytes,migrations:metadata.schema.length};
  }
  if(one){
    backupTime(name); // Only canonical file names directly under directory.
    const backupFile=join(directory,name);
    if(action==='verify'){
      const {metadata,bytes}=await verifyBackup({backupFile,keyFile});
      await validateManifest(metadata,{...origin,backupFile});
      return {startedAt:metadata.startedAt,bytes,migrations:metadata.schema.length};
    }
    const tempDir=await privateDirectory(env.HARMONIOUS_RESTORE_TEMP);
    requireSetting([keyDir,directory].every(d=>!inside(tempDir,d)&&!inside(d,tempDir)),
      'Use a dedicated encrypted or memory-backed restore directory.');
    return withRecoverySandbox(sandbox=>checkRestore({backupFile,keyFile,tempDir,...origin,sandbox}));
  }
  const keepHourly=Number(env.HARMONIOUS_KEEP_HOURLY??0);
  const {sha256,...status}=await backupStatus({directory,keyFile,keepHourly,
    maxAgeHours:Number(env.HARMONIOUS_MAX_AGE_HOURS??24),validateMetadata:m=>validateManifest(m,origin)});
  if(action==='retention'){
    return retentionPlan((await readdir(directory)).filter(f=>f.endsWith('.hbk')),{keepHourly});
  }
  return status;
}

if(import.meta.main){
  const args=process.argv.slice(2);
  try{
    const result=await runBackup(args);
    console.log(typeof result==='string'?result:JSON.stringify(result));
  }catch(error){
    // Keep paths, credentials, child diagnostics and data out of scheduler logs.
    console.error(error instanceof SetupError?error.message:
      'Backup command failed. Check inputs and access, then follow docs/recovery.md. No recovery point confirmed.');
    process.exitCode=1;
  }
}
