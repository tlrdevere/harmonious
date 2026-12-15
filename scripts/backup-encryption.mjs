// HARMONIOUS-BACKUP-1, followed by 32 random salt bytes and ordered AES-GCM
// frames. Each frame has a type byte, uint32 BE length, ciphertext and 16-byte
// tag. The file and frame headers are associated data. The final encrypted JSON
// frame commits to the complete byte count, SHA-256 and the caller's metadata.
import {createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes} from 'node:crypto';
import {constants,link,mkdtemp,open,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';

const magic=Buffer.from('HARMONIOUS-BACKUP-1\n');
const dataFrame=0,manifestFrame=1,chunkBytes=1024*1024,metadataLimit=8*chunkBytes;
const invalid=()=>new Error('Invalid, incomplete or unauthenticated backup.');

async function readExactly(file,size){
  const buffer=Buffer.alloc(size);
  let offset=0;
  while(offset<size){
    const {bytesRead}=await file.read(buffer,offset,size-offset);
    if(!bytesRead)throw invalid();
    offset+=bytesRead;
  }
  return buffer;
}

async function readFileHandle(path){
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    if(!(await file.stat()).isFile())throw new Error('A regular file is required.');
    return file;
  }catch(error){
    await file.close();
    throw error;
  }
}

async function privateFile(path,write){
  if(!process.getuid)throw new Error('Private backups require POSIX file permissions.');
  const file=await open(path,'wx',0o600);
  try{
    const result=await write(file);
    await file.sync();
    return result;
  }finally{
    await file.close();
  }
}

// A hard link publishes a complete, verified file atomically without replacing
// a previous backup or key. The staging directory is on the same filesystem.
async function publish(path,write,verify){
  const parent=dirname(path),stage=await mkdtemp(join(parent,'.harmonious-'));
  try{
    const partial=join(stage,'partial');
    const expected=await privateFile(partial,write);
    const verified=await verify(partial,expected);
    await link(partial,path);
    const directory=await open(parent,'r');
    try{await directory.sync();}finally{await directory.close();}
    return verified;
  }finally{
    await rm(stage,{recursive:true,force:true});
  }
}

async function readKey(path){
  const file=await readFileHandle(path);
  try{
    const {mode,size,uid}=await file.stat();
    if(uid!==process.getuid?.()||![0o400,0o600].includes(mode&0o777)||size!==32)
      throw new Error('Use a private 32-byte key file owned by the current user (0400 or 0600).');
    return await readExactly(file,32);
  }finally{
    await file.close();
  }
}

export async function createBackupKey(keyFile){
  const key=randomBytes(32);
  try{
    await publish(keyFile,file=>file.writeFile(key),async path=>{
      const saved=await readKey(path);
      try{if(!saved.equals(key))throw new Error('Key readback failed.');}
      finally{saved.fill(0);}
    });
  }finally{
    key.fill(0);
  }
}

// HKDF yields a fresh key for each file. The frame index is the unique nonce
// under that key. Reordering or dropping a frame breaks authentication.
async function deriveKey(keyFile,header){
  const master=await readKey(keyFile);
  try{return Buffer.from(hkdfSync('sha256',master,header.subarray(magic.length),magic,32));}
  finally{master.fill(0);}
}

function nonce(index){
  const iv=Buffer.alloc(12);
  iv.writeBigUInt64BE(index,4);
  return iv;
}

async function seal(file,key,header,index,type,plain){
  const frame=Buffer.alloc(5);
  frame[0]=type;
  frame.writeUInt32BE(plain.length,1);
  const cipher=createCipheriv('aes-256-gcm',key,nonce(index));
  cipher.setAAD(Buffer.concat([header,frame]));
  await file.writeFile(Buffer.concat([frame,cipher.update(plain),cipher.final(),cipher.getAuthTag()]));
}

async function* chunks(input){
  const block=Buffer.alloc(chunkBytes);
  let used=0;
  for await(const source of input){
    if(!(source instanceof Uint8Array))throw new Error('Expected a binary dump stream.');
    let offset=0;
    while(offset<source.length){
      const n=Math.min(chunkBytes-used,source.length-offset);
      block.set(source.subarray(offset,offset+n),used);
      offset+=n;
      used+=n;
      if(used===chunkBytes){
        yield block;
        used=0;
      }
    }
  }
  if(used)yield block.subarray(0,used);
}

function checkMetadata(metadata){
  if(!metadata||typeof metadata!=='object'||Array.isArray(metadata)||Buffer.byteLength(JSON.stringify(metadata))>metadataLimit)
    throw new Error('Expected a backup metadata object of at most 8 MiB.');
}

export async function encryptBackup({input,backupFile,keyFile,metadata,complete}){
  // Keep failures emitted during asynchronous file setup attached to this job.
  let streamError;
  const remember=error=>{streamError=error;};
  input.on('error',remember);
  try{
    checkMetadata(metadata);
    return await publish(backupFile,async file=>{
      const header=Buffer.concat([magic,randomBytes(32)]);
      const key=await deriveKey(keyFile,header),hash=createHash('sha256');
      let bytes=0,index=0n;
      try{
        await file.writeFile(header);
        for await(const chunk of chunks(input)){
          bytes+=chunk.length;
          hash.update(chunk);
          await seal(file,key,header,index++,dataFrame,chunk);
        }
        if(streamError)throw streamError;
        // A child process can close stdout cleanly yet exit unsuccessfully.
        await complete?.();
        if(!Number.isSafeInteger(bytes)||!bytes)throw new Error('Invalid or empty database dump.');
        checkMetadata(metadata);
        const result={metadata,bytes,sha256:hash.digest('hex')};
        await seal(file,key,header,index,manifestFrame,Buffer.from(JSON.stringify(result)));
        return result;
      }finally{
        key.fill(0);
      }
    },async (path,expected)=>{
      const actual=await verifyBackup({backupFile:path,keyFile});
      if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error('Backup readback failed.');
      return actual;
    });
  }finally{
    input.off('error',remember);
    input.destroy();
  }
}

async function unpack(file,key,header,output){
  const hash=createHash('sha256');
  let bytes=0;
  for(let index=0n;;index++){
    const frame=await readExactly(file,5),type=frame[0],length=frame.readUInt32BE(1);
    if(type!==dataFrame&&type!==manifestFrame)throw invalid();
    if(!length||length>(type===dataFrame?chunkBytes:metadataLimit+512))throw invalid();
    const cipher=await readExactly(file,length),tag=await readExactly(file,16);
    const decipher=createDecipheriv('aes-256-gcm',key,nonce(index),{authTagLength:16});
    decipher.setAAD(Buffer.concat([header,frame]));
    decipher.setAuthTag(tag);
    const plain=decipher.update(cipher);
    try{decipher.final();}catch{throw invalid();}
    if(type===dataFrame){
      bytes+=plain.length;
      hash.update(plain);
      if(output)await output.writeFile(plain);
      continue;
    }
    if((await file.read(Buffer.alloc(1))).bytesRead)throw invalid();
    let result;
    try{result=JSON.parse(plain.toString('utf8'));}catch{throw invalid();}
    if(!bytes||!Number.isSafeInteger(bytes)||result?.bytes!==bytes||result.sha256!==hash.digest('hex'))throw invalid();
    checkMetadata(result.metadata);
    return result;
  }
}

async function readArchive({backupFile,keyFile},output){
  const file=await readFileHandle(backupFile);
  try{
    const header=await readExactly(file,magic.length+32);
    if(!header.subarray(0,magic.length).equals(magic))throw invalid();
    const key=await deriveKey(keyFile,header);
    try{return await unpack(file,key,header,output);}finally{key.fill(0);}
  }finally{
    await file.close();
  }
}

export async function verifyBackup(options){
  return readArchive(options);
}

// Only authenticated frames reach private staging. No restore process gets
// access until the entire archive, including its manifest and EOF, checks out.
export async function withDecryptedBackup(options,restore){
  const stage=await mkdtemp(join(options.tempDir??tmpdir(),'harmonious-restore-'));
  try{
    const dumpFile=join(stage,'database.dump');
    const result=await privateFile(dumpFile,file=>readArchive(options,file));
    return await restore({...result,dumpFile});
  }finally{
    await rm(stage,{recursive:true,force:true});
  }
}
