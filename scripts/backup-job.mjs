// Optional operator-host entry point. No installer or scheduler runs on import.
import {execFile} from 'node:child_process';
import {lstat,realpath} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {promisify} from 'node:util';
import {runBackup} from './backup.mjs';

const execute=promisify(execFile);
const childOptions={env:{PATH:'/usr/bin:/bin'},timeout:15000,maxBuffer:16384};
async function mounted(env){
  const dir=env.HARMONIOUS_BACKUP_DIR,source=env.HARMONIOUS_BACKUP_SOURCE;
  if(!source||!isAbsolute(dir||'')||dir==='/'||await realpath(dir)!==dir)return false;
  const result=await execute('/usr/bin/findmnt',['--json','-o','TARGET,SOURCE','--target',dir],childOptions);
  const mounts=JSON.parse(result.stdout).filesystems;
  return mounts.length===1&&mounts[0].target===dir&&mounts[0].source===source;
}

// The operator provides a local hook for their chosen monitoring service.
// Its arguments are fixed labels. It gets no database or backup environment.
async function reporter(env){
  const file=env.HARMONIOUS_BACKUP_NOTIFY;
  if(!isAbsolute(file||'')||await realpath(file)!==file)throw Error('Invalid reporting hook.');
  const info=await lstat(file);
  if(!info.isFile()||![0,process.getuid()].includes(info.uid)||(info.mode&0o022)||!(info.mode&0o111))
    throw Error('Untrusted reporting hook.');
  return (job,state)=>execute(file,[job,state],childOptions);
}

export async function runJob(job,settings=process.env,{backup=runBackup,checkMount=mounted,reporterFor=reporter}={}){
  if(!['capture','monitor','manual'].includes(job))throw Error('Use capture, monitor or manual.');
  const env={...settings,HARMONIOUS_MAX_AGE_HOURS:settings.HARMONIOUS_MAX_AGE_HOURS??'18'};
  let notify,receipt,stage='reporting setup';
  try{
    if(job!=='manual')notify=await reporterFor(env);
    stage='storage check';
    if(!await checkMount(env))throw Error();
    if(job!=='monitor'){
      stage='capture';
      const {file,startedAt,bytes}=await backup(['create'],env);
      stage='archive readback';
      const verified=await backup(['verify',file],env);
      if(!file||!bytes||!startedAt||verified.startedAt!==startedAt||verified.bytes!==bytes)throw Error();
      receipt={file,startedAt,bytes};
    }
    stage='freshness check';
    const status=await backup(['status'],env);
    stage='storage recheck';
    if(!await checkMount(env))throw Error();
    // Return the exact new file, even if another copy arrived during capture.
    if(job==='manual')return {job,...receipt,verified:true};
    stage='success notification';
    await notify(job,'ok');
    return {job,startedAt:status.startedAt,ageHours:status.ageHours,backups:status.backups};
  }catch{
    if(job==='manual')throw Error('Manual backup failed during '+stage+'. No new recovery point confirmed.');
    let alerted=false;
    if(notify)try{await notify(job,'failed');alerted=true;}catch{}
    throw Error('Backup job failed during '+stage+'.'+(alerted?'':' Delivery unconfirmed.'));
  }
}

if(import.meta.main){
  try{
    if(process.argv.length!==3)throw Error('Use capture, monitor or manual.');
    console.log(JSON.stringify(await runJob(process.argv[2])));
  }catch(error){
    console.error(error.message);
    process.exitCode=1;
  }
}
