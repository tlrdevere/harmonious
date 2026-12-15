import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readdir,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {createBackupKey,encryptBackup} from '../scripts/backup-encryption.mjs';
import {backupStatus,retentionPlan} from '../scripts/backup-status.mjs';

const hour=3_600_000,day=24*hour;
const monday=Date.parse('2027-01-04T00:00:00.000Z');
const iso=time=>new Date(time).toISOString();
const name=(time,id='0123abcd')=>'harmonious-'+iso(time).replace(/[:.]/g,'-')+'-'+id+'.hbk';

// A partial Monday, the preceding Sunday and the year boundary distinguish
// calendar weeks from rolling 7-day intervals counted from today.
const days=Array.from({length:91},(_,i)=>name(monday-i*day)).reverse();
const daily=retentionPlan(days);
assert.equal(daily.daily,30);
assert.equal(daily.weekly,12);
assert.equal(daily.hourly,0);
assert.deepEqual(daily.keep,[...days.slice(-30).reverse(),...Array.from({length:6},(_,i)=>name(monday-(36+7*i)*day))]);
assert.equal(daily.keep.length+daily.review.length,days.length);
assert.deepEqual(retentionPlan([...days,days.at(-1)]),daily);
const series=[name(monday),name(monday+1),name(monday+hour),name(monday+2*hour)];
assert.deepEqual(retentionPlan(series,{keepHourly:3}),{
  keep:[series[3],series[2],series[1]],review:[series[0]],daily:1,weekly:1,hourly:3
});
assert.equal(retentionPlan([name(monday),name(monday-400*day)]).keep.length,2);
for(const keepHourly of [-1,NaN,1.5,'24'])assert.throws(()=>retentionPlan(days,{keepHourly}),/retention/);
assert.throws(()=>retentionPlan(['harmonious-2026-02-29T12-00-00-000Z-01234567.hbk']),/Invalid backup date/);
assert.throws(()=>retentionPlan(['../'+name(monday)]),/filename/);

// Key ownership and mode checks require POSIX. All files here are disposable.
async function exercise(root){
  const keyFile=join(root,'current'),oldKey=join(root,'previous'),directory=join(root,'copies');
  const input=Buffer.from('PGDMP fictional database');
  const options={directory,keyFile,now:monday+hour};
  const check=overrides=>backupStatus({...options,...overrides});
  const publish=(time,metadata={},key=keyFile)=>encryptBackup({
    backupFile:join(directory,name(time)),keyFile:key,input:Readable.from([input]),
    metadata:{format:'harmonious-postgres-v1',scope:'harmonious+auth-users-identities',
      source:'operator',startedAt:iso(time),...metadata}
  });
  await assert.rejects(check(),/Cannot read/);
  await mkdir(directory);
  await mkdir(join(directory,'.harmonious-staging'));
  await assert.rejects(check(),/No completed/);
  await createBackupKey(keyFile);
  await createBackupKey(oldKey);
  await publish(monday-day,{},oldKey);
  await publish(monday);
  const files=async()=>Promise.all((await readdir(directory)).filter(n=>n.endsWith('.hbk')).sort()
    .map(async n=>[n,await readFile(join(directory,n))]));
  const before=await files();
  // A retired encryption key is unnecessary for checking today's archive.
  assert.deepEqual(await check({maxAgeHours:1}),{
    backups:2,startedAt:iso(monday),ageHours:1,bytes:input.length,
    sha256:createHash('sha256').update(input).digest('hex'),
    retention:{keep:2,review:0,daily:2,weekly:2,hourly:0}
  });
  for(const maxAgeHours of [0,-1,Infinity,NaN,'24'])await assert.rejects(check({maxAgeHours}),/positive/);
  await assert.rejects(check({maxAgeHours:1,now:monday+hour+1}),/maximum age/);
  await assert.rejects(check({now:monday+day+1}),/maximum age/);
  await assert.rejects(check({now:monday-1}),/future/);
  await assert.rejects(check({keyFile:oldKey}),/authenticated/);
  await assert.rejects(check({validateMetadata:()=>false}),/metadata validation/);
  await assert.rejects(check({validateMetadata:async()=>{throw Error('sensitive details');}}),
    error=>/metadata validation/.test(error.message)&&!error.message.includes('sensitive'));
  assert.deepEqual(await files(),before);

  // Authenticated metadata, including the exact UTC time, must match.
  await publish(monday+1,{source:'drill'});
  await assert.rejects(check(),/Unexpected metadata/);
  assert.equal((await check({source:'drill'})).startedAt,iso(monday+1));
  await publish(monday+2,{scope:'workspace'});
  await assert.rejects(check(),/Unexpected metadata/);
  await publish(monday+3,{format:'other'});
  await assert.rejects(check(),/Unexpected metadata/);
  await publish(monday+4,{startedAt:iso(monday-day)});
  await assert.rejects(check(),/Unexpected metadata/);

  // Never skip a damaged newest copy, even with a valid same-time sibling.
  await publish(monday+5);
  await writeFile(join(directory,name(monday+5,'00000000')),Buffer.from('incomplete'));
  await assert.rejects(check(),/authenticated/);
  await writeFile(join(directory,name(monday+6)),Buffer.from('incomplete'));
  await assert.rejects(check(),/authenticated/);
  await writeFile(join(directory,'invalid.hbk'),'invalid');
  await assert.rejects(check(),/filename/);
  await symlink(join(directory,name(monday)),join(directory,name(monday+7)));
  await assert.rejects(check(),/regular backup/);
}

if(process.platform!=='win32'){
  const root=await mkdtemp(join(tmpdir(),'harmonious-status-'));
  try{await exercise(root);}finally{await rm(root,{recursive:true,force:true});}
  console.log('Backup age, authenticated metadata, key rotation, corruption and UTC retention checks passed.');
}else console.log('UTC retention checks passed. Encrypted monitoring tests require POSIX key permissions.');
