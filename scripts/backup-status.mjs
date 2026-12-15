import {lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {verifyBackup} from './backup-encryption.mjs';

const HOUR=3_600_000;
const pattern=/^harmonious-(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3})Z-[0-9a-f]{8}\.hbk$/;

function catalog(filenames){
  // Canonical UTC timestamps sort lexically, with a stable suffix tie-break.
  return [...new Set(filenames)].sort().reverse().map(name=>{
    const match=pattern.exec(name);
    if(!match)throw Error('Unexpected backup filename in the backup directory.');
    const startedAt=match[1]+':'+match[2]+':'+match[3]+'.'+match[4]+'Z';
    const time=Date.parse(startedAt);
    if(!Number.isFinite(time)||new Date(time).toISOString()!==startedAt)throw Error('Invalid backup date in the backup directory.');
    return {name,startedAt,time};
  });
}

export function backupTime(name){
  return catalog([name])[0].startedAt;
}

function selectCopies(copies,keepHourly){
  if(!Number.isSafeInteger(keepHourly)||keepHourly<0)throw Error('Hourly retention must be a nonnegative integer.');
  const hours=new Set(),days=new Set(),weeks=new Set(),keep=[],review=[];
  for(const {time,name} of copies){
    const hour=Math.floor(time/HOUR),day=Math.floor(hour/24);
    const week=Math.floor((day+3)/7); // 1970-01-01 was Thursday. Weeks start Monday UTC.
    const hourly=hours.size<keepHourly&&!hours.has(hour);
    const daily=days.size<30&&!days.has(day);
    const weekly=weeks.size<12&&!weeks.has(week);
    if(hourly)hours.add(hour);
    if(daily)days.add(day);
    if(weekly)weeks.add(week);
    if(hourly||daily||weekly)keep.push(name);
    else review.push(name);
  }
  return {keep,review,hourly:hours.size,daily:days.size,weekly:weeks.size};
}

// Advisory only. Check older copies with their original keys before making
// retention decisions. Missing periods never displace an existing copy.
export function retentionPlan(filenames,{keepHourly=0}={}){
  return selectCopies(catalog(filenames),keepHourly);
}

async function listCopies(directory){
  let entries;
  try{
    if(!(await lstat(directory)).isDirectory())throw Error();
    entries=await readdir(directory,{withFileTypes:true});
  }catch{throw Error('Cannot read the backup directory.');}
  const files=entries.filter(entry=>/\.hbk$/i.test(entry.name));
  if(!files.length)throw Error('No completed backup found.');
  if(files.some(entry=>!entry.isFile()))throw Error('Expected regular backup files only.');
  return catalog(files.map(entry=>entry.name));
}

// Authenticate the newest timestamp, including any ties. A failed check must
// surface even when the previous job is still inside the allowed age window.
export async function backupStatus({directory,keyFile,maxAgeHours=24,keepHourly=0,source='operator',validateMetadata,now}){
  if(!Number.isFinite(maxAgeHours)||maxAgeHours<=0||!Number.isFinite(maxAgeHours*HOUR))throw Error('Maximum backup age must be a positive number of hours.');
  if(now!==undefined&&!Number.isSafeInteger(now))throw Error('Invalid backup check time.');
  if(!['operator','drill'].includes(source))throw Error('Invalid backup source.');
  const copies=await listCopies(directory);
  const {keep,review,...periods}=selectCopies(copies,keepHourly);
  const {time,startedAt}=copies[0];
  let verified;
  for(const copy of copies){
    if(copy.time!==time)break;
    let result;
    try{
      result=await verifyBackup({backupFile:join(directory,copy.name),keyFile});
    }catch{throw Error('Newest backup could not be authenticated. Check the backup file and key.');}
    const {metadata,bytes,sha256}=result;
    if(!Number.isSafeInteger(bytes)||bytes<1||typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)){
      throw Error('Newest backup has an invalid payload.');
    }
    if(metadata?.startedAt!==startedAt||metadata.format!=='harmonious-postgres-v1'||
       metadata.scope!=='harmonious+auth-users-identities'||metadata.source!==source){
      throw Error('Unexpected metadata in the newest backup.');
    }
    try{
      if(validateMetadata&&await validateMetadata(metadata)===false)throw Error();
    }catch{throw Error('Newest backup failed metadata validation.');}
    verified??={bytes,sha256};
  }
  // A large readback can itself use part of the allowed age window.
  const age=(now??Date.now())-time;
  if(age<0)throw Error('Newest backup is dated in the future.');
  if(age>maxAgeHours*HOUR)throw Error('Newest backup exceeds the maximum age.');
  return {backups:copies.length,startedAt,ageHours:age/HOUR,...verified,
    retention:{keep:keep.length,review:review.length,...periods}};
}
