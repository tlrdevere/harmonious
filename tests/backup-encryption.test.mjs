import assert from 'node:assert/strict';
import {createCipheriv,createHash,hkdfSync,randomBytes} from 'node:crypto';
import {chmod,mkdir,mkdtemp,open,readFile,readdir,rm,stat,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {Readable} from 'node:stream';
import {createBackupKey,encryptBackup,verifyBackup,withDecryptedBackup} from '../scripts/backup-encryption.mjs';

const root=await mkdtemp(join(tmpdir(),'harmonious-encryption-test-'));
const keyFile=join(root,'key'),otherKey=join(root,'other'),archives=join(root,'archives'),tempDir=join(root,'scratch');
const backupFile=join(archives,'fictional.hbk'),options={backupFile,keyFile,tempDir};
const metadata={format:'pg-custom',createdAt:'2026-12-01T00:00:00.000Z',scope:['fictional_table'],revision:17};
const block=1024*1024,magic=Buffer.from('HARMONIOUS-BACKUP-1\n'),headerSize=magic.length+32,frameSize=5+block+16;
const data=Buffer.concat([Buffer.alloc(block,17),Buffer.alloc(block,42),Buffer.from('A fictional participant')]);
const digest=value=>createHash('sha256').update(value).digest('hex');
const expected={bytes:data.length,sha256:digest(data),metadata};
const permissions=async path=>(await stat(path)).mode&0o777;
const missing=path=>assert.rejects(stat(path),{code:'ENOENT'});
const encrypt=overrides=>encryptBackup({...options,metadata,input:Readable.from([data.subarray(0,7),data.subarray(7)]),...overrides});

async function refuseRestore(settings){
  let called=false;
  await assert.rejects(withDecryptedBackup(settings,async()=>{called=true;}));
  assert.equal(called,false,'A failed archive must never reach the restore target');
  assert.deepEqual(await readdir(tempDir),[]);
}

// Independently encode two authentic frames with inconsistent totals. A valid
// GCM tag alone must not bypass byte count or SHA-256 verification.
async function inconsistentArchive(summary){
  const salt=randomBytes(32),header=Buffer.concat([magic,salt]);
  const key=hkdfSync('sha256',await readFile(keyFile),salt,magic,32);
  function frame(type,plain){
    const fields=Buffer.alloc(5),iv=Buffer.alloc(12);
    fields[0]=type;
    fields.writeUInt32BE(plain.length,1);
    iv[11]=type;
    const cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.concat([header,fields]));
    return Buffer.concat([fields,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  }
  return Buffer.concat([header,frame(0,Buffer.from('x')),frame(1,Buffer.from(JSON.stringify({metadata,...summary})))]);
}

async function test(){
  if(!process.getuid){
    await assert.rejects(createBackupKey(keyFile),/POSIX/);
    await missing(keyFile);
    return;
  }
  await mkdir(archives);
  await mkdir(tempDir);
  await createBackupKey(keyFile);
  await createBackupKey(otherKey);
  const key=await readFile(keyFile);
  assert.equal(key.length,32);
  assert.equal(await permissions(keyFile),0o600);
  assert(!key.equals(await readFile(otherKey)));
  await assert.rejects(createBackupKey(keyFile),{code:'EEXIST'});
  assert(key.equals(await readFile(keyFile)));
  await chmod(keyFile,0o640);
  await assert.rejects(encrypt(),/private 32-byte/);
  await chmod(keyFile,0o400);
  const short=join(root,'short'),alias=join(root,'alias');
  await writeFile(short,Buffer.alloc(31),{mode:0o600});
  await symlink(keyFile,alias);
  for(const bad of [short,alias,root])await assert.rejects(encrypt({keyFile:bad}));
  assert.deepEqual(await readdir(archives),[]);

  // Failure before setup, mid-stream, or after EOF must leave no archive.
  const early=new Readable({read(){}});
  const pending=encrypt({input:early});
  early.destroy(new Error('early error'));
  await assert.rejects(pending,/early error/);
  const broken=Readable.from((async function*(){yield data;throw new Error('mid-stream error');})());
  await assert.rejects(encrypt({input:broken}),/mid-stream error/);
  await assert.rejects(encrypt({input:Readable.from([])}),/empty/);
  await assert.rejects(encrypt({metadata:{huge:'x'.repeat(8*block)}}),/8 MiB/);
  await assert.rejects(encrypt({complete:async()=>{throw new Error('dump exited unsuccessfully');}}),/dump exited/);
  assert.deepEqual(await readdir(archives),[]);

  // Simulate storage corruption between writing a frame and reading it back.
  await assert.rejects(encrypt({complete:async()=>{
    const [name]=await readdir(archives),stage=join(archives,name);
    await missing(backupFile);
    assert.equal(await permissions(stage),0o700);
    const path=join(stage,'partial');
    assert.equal(await permissions(path),0o600);
    const file=await open(path,'r+');
    try{await file.write(Buffer.from([0]),0,1,0);}finally{await file.close();}
  }}),/unauthenticated/);
  assert.deepEqual(await readdir(archives),[]);

  assert.deepEqual(await encrypt(),expected);
  assert.deepEqual(await verifyBackup(options),expected);
  assert.equal(await permissions(backupFile),0o600);
  const original=await readFile(backupFile);
  assert(!original.includes('A fictional participant'));
  assert(!original.includes('fictional_table'));
  assert(!original.includes(key));
  await assert.rejects(encrypt(),{code:'EEXIST'});
  assert(original.equals(await readFile(backupFile)));
  const second=join(archives,'second.hbk');
  const concurrent=await Promise.allSettled([encrypt({backupFile:second}),encrypt({backupFile:second})]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),['fulfilled','rejected']);
  assert.equal(concurrent.find(r=>r.status==='rejected').reason.code,'EEXIST');
  assert.deepEqual(await verifyBackup({...options,backupFile:second}),expected);
  assert.deepEqual((await readdir(archives)).sort(),['fictional.hbk','second.hbk']);
  assert(!original.equals(await readFile(second)));
  const large=join(archives,'schema.hbk');
  await encrypt({backupFile:large,metadata:{schema:'s'.repeat(2*block)}});
  assert.equal((await verifyBackup({...options,backupFile:large})).metadata.schema.length,2*block);

  assert.equal(await withDecryptedBackup(options,async({dumpFile,...result})=>{
    assert.deepEqual(result,expected);
    assert.equal(await permissions(dirname(dumpFile)),0o700);
    assert.equal(await permissions(dumpFile),0o600);
    assert(data.equals(await readFile(dumpFile)));
    return 'restored';
  }),'restored');
  assert.deepEqual(await readdir(tempDir),[]);
  await assert.rejects(withDecryptedBackup(options,async()=>{throw new Error('restore failed');}),/restore failed/);
  assert.deepEqual(await readdir(tempDir),[]);
  await refuseRestore({...options,keyFile:otherKey});

  const damaged=join(archives,'damaged.hbk');
  async function reject(bytes){
    await writeFile(damaged,bytes,{mode:0o600});
    const settings={...options,backupFile:damaged};
    await assert.rejects(verifyBackup(settings),/unauthenticated/);
    await refuseRestore(settings);
  }
  for(const position of [0,magic.length,headerSize,headerSize+1,headerSize+5,headerSize+frameSize-1,original.length-17,original.length-1]){
    const changed=Buffer.from(original);
    changed[position]^=0xff;
    await reject(changed);
  }
  for(const end of [0,headerSize-1,headerSize+frameSize,original.length-1])await reject(original.subarray(0,end));
  await reject(Buffer.concat([original,Buffer.from([0])]));
  await reject(Buffer.concat([original.subarray(0,headerSize),original.subarray(headerSize+frameSize,headerSize+2*frameSize),
    original.subarray(headerSize,headerSize+frameSize),original.subarray(headerSize+2*frameSize)]));
  await reject(await inconsistentArchive({bytes:2,sha256:digest('x')}));
  await reject(await inconsistentArchive({bytes:1,sha256:digest('y')}));
}

try{
  await test();
  console.log(process.getuid?'Encrypted backup streaming, authentication and cleanup passed.':'Backup encryption requires POSIX permissions. Refusal verified.');
}finally{
  await rm(root,{recursive:true,force:true});
}
