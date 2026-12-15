import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runJob} from '../scripts/backup-job.mjs';

const archive={file:'fictional.hbk',startedAt:'2026-12-15T01:00:00.000Z',bytes:1200};
const fresh={startedAt:archive.startedAt,ageHours:1,backups:1};
function scenario({storage=[true,true],fail,readback=archive}={}){
  const calls=[];
  const dependencies={
    async checkMount(){calls.push('mount');return storage.shift();},
    async reporterFor(){return async(job,state)=>{
      calls.push([job,state]);
      if(fail==='notify')throw Error('sensitive reporting details');
    };},
    async backup(args,env){
      calls.push(args);
      assert.equal(env.HARMONIOUS_MAX_AGE_HOURS,'18');
      if(fail===args[0])throw Error('sensitive database details');
      if(args[0]==='create')return archive;
      if(args[0]==='verify')return readback;
      if(args[0]==='status')return fresh;
      assert.fail('Unexpected command');
    }
  };
  return {calls,dependencies};
}
for(const job of ['capture','monitor','manual']){
  const {calls,dependencies}=scenario();
  const manual=job==='manual';
  if(manual)dependencies.reporterFor=()=>assert.fail('Manual backups do not use the reporting hook');
  assert.deepEqual(await runJob(job,{},dependencies),manual?{job,...archive,verified:true}:{job,...fresh});
  assert.deepEqual(calls,['mount',...(job!=='monitor'?[['create'],['verify',archive.file]]:[]),
    ['status'],'mount',...(manual?[]:[[job,'ok']])]);
  for(const opts of [{storage:[false]},{storage:[true,false]},{fail:'status'},...(manual?[]:[{fail:'notify'}]),
    ...(job!=='monitor'?[{fail:'create'},{fail:'verify'},{readback:{...archive,bytes:1}}]:[])]){
    const missing=opts.storage?.[0]===false;
    const s=scenario(opts);
    await assert.rejects(runJob(job,{},s.dependencies),error=>
      !error.message.includes('sensitive')&&error.message.includes(manual?'No new recovery point confirmed':'Backup job failed'));
    if(manual)assert(!s.calls.some(c=>c[0]==='manual'));
    else assert.deepEqual(s.calls.at(-1),[job,'failed']);
    if(missing)assert.deepEqual(s.calls,['mount',...(manual?[]:[[job,'failed']])]);
    if(opts.fail!=='notify')assert(!s.calls.some(c=>c[1]==='ok'));
  }
}
await assert.rejects(runJob('restore',{}),/capture, monitor or manual/);
if(process.platform==='linux'){
  // A real local hook sees only the job name and state. No outbound delivery.
  const temp=await mkdtemp(join(tmpdir(),'harmonious-notify-'));
  try{
    const hook=join(temp,'report'),log=join(temp,'events');
    await writeFile(hook,'#!/bin/sh\n[ -z "$PGPASSFILE$HARMONIOUS_BACKUP_KEY_FILE" ] || exit 1\nprintf "%s %s\\n" "$1" "$2" >> "$0.events"\n',{mode:0o700});
    const env={HARMONIOUS_BACKUP_DIR:temp,HARMONIOUS_BACKUP_SOURCE:'fixture.invalid:/offsite',
      HARMONIOUS_BACKUP_NOTIFY:hook,HARMONIOUS_BACKUP_KEY_FILE:'private',PGPASSFILE:'private'};
    await assert.rejects(runJob('capture',env),/storage check/);
    await assert.rejects(runJob('manual',env),/storage check/);
    const {dependencies}=scenario();
    delete dependencies.reporterFor;
    await runJob('monitor',env,dependencies);
    assert.equal(await readFile(hook+'.events','utf8'),'capture failed\nmonitor ok\n');
    await assert.rejects(runJob('capture',{...env,HARMONIOUS_BACKUP_NOTIFY:log}),/Delivery unconfirmed/);
  }finally{await rm(temp,{recursive:true,force:true});}
}
console.log('Manual and scheduled backup mount checks, independent monitoring, failure alerts and readback passed.');
