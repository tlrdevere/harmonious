// Optional recovery rehearsal only. Docker's local socket is the only endpoint.
// The image pulls finish before any fictional data or credentials exist.
import {execFile,spawn} from 'node:child_process';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {Duplex} from 'node:stream';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';

const postgres='docker.io/library/postgres:17.7-bookworm@sha256:86e0b703649d7a792bd9243ee28afc9d8f7c6b2b5638077c9d6882d4d472bbfd';
const gotrue='docker.io/supabase/gotrue:v2.186.0@sha256:f2112b9289422f205df4ea15b8b550d425ae42528ea54521faa32cc7b62490de';
const local='--host=unix:///var/run/docker.sock';
const run=promisify(execFile);
const secret=()=>randomBytes(32).toString('hex');
const options=['run','--detach','--rm','--pull=never','--read-only','--log-driver=none',
  '--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=16m,mode=1777'];
const endpoint='http://127.0.0.1:9999';

// Keep credentials, rows and HTTP responses out of process arguments and errors.
async function docker(args,message,input='',env=process.env){
  try{
    const task=run('docker',[local,...args],{timeout:180000,maxBuffer:16*1024*1024,env});
    task.child.stdin.on('error',()=>{}); // Docker reports an early exit below.
    task.child.stdin.end(input);
    return (await task).stdout;
  }catch{throw new Error(message);}
}
async function prepare(image){
  try{await docker(['image','inspect','--format={{.Id}}',image],'Image not cached.');}
  catch{await docker(['pull',image],'Check the local Docker socket and access to the pinned recovery images.');}
}
async function stop(id){
  const message='Could not remove a temporary recovery container.';
  try{await docker(['stop',id],message);}
  catch{/* A failed startup may already have triggered Docker's --rm. */}
  // Docker can acknowledge stop before --rm has finished removing the container.
  await ready(async()=>{
    if((await docker(['ps','-aq','--filter=id='+id],message)).trim())throw new Error(message);
  });
}
async function ready(check){
  for(let attempts=0;;attempts++){
    try{await check();return;}
    catch(error){if(attempts>=60)throw error;await sleep(150);}
  }
}
function database(container,db){
  const args=['exec','-i','-e','PGHOST=/tmp','-e','PGUSER=postgres','-e','PGDATABASE='+db,container];
  const exec=(command,input)=>docker([...args,...command],'Recovery database command failed on '+db+'.',input);
  return {container,db,exec,
    spawn:command=>spawn('docker',[local,...args,...command]),
    sql:async input=>(await exec(['psql','-XqAt','-v','ON_ERROR_STOP=1'],input)).trim()
  };
}

export async function withRecoverySandbox(rehearse){
  await prepare(postgres);
  await prepare(gotrue);
  const container=(await docker([...options,'--network=none','--user=postgres',
    '--tmpfs=/var/lib/postgresql/data:rw,nosuid,nodev,noexec,size=512m,mode=1777',
    '--entrypoint=sh',postgres,'-c',`initdb -D "$PGDATA/db" --auth-local=peer --auth-host=scram-sha-256 >/dev/null &&
      exec postgres -D "$PGDATA/db" -k /tmp -c listen_addresses=127.0.0.1`],
    'Could not start the isolated PostgreSQL container.')).trim();
  const admin=database(container,'postgres'),source=database(container,'source'),restored=database(container,'restored');
  const dbPassword=secret(),fictional=new Map();
  let auth,closing,restoredKey;
  async function stopAuth(){
    const id=await auth?.catch(()=>null);
    if(id)await stop(id);
    auth=null;
    restoredKey=null;
  }
  // If interrupted, let any in-flight startup finish before removing it.
  // Stopping the containers also ends active dump and restore streams.
  async function close(){
    try{await stopAuth();}
    finally{await stop(container);}
  }
  function interrupt(){
    closing??=close();
    closing.catch(()=>{}); // Propagate cleanup failures from finally.
  }
  async function request(path,body,bearer){
    if(!auth)throw new Error('Start the recovery Auth service first.');
    // Run the HTTP connection inside Auth's isolated loopback namespace.
    // Only stdin carries the temporary authorization header and request body.
    const command=['exec','-i',await auth,'nc','-n','-w','4','127.0.0.1','9999'];
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(new Error('Isolated Supabase Auth request failed at '+path+'.'));
      const headers={'Connection':'close','Content-Type':'application/json'};
      if(bearer)headers.Authorization='Bearer '+bearer;
      const createConnection=()=>{
        const child=spawn('docker',[local,...command],{timeout:10000});
        child.on('error',fail);
        child.stderr.resume();
        return Duplex.from({readable:child.stdout,writable:child.stdin});
      };
      const req=httpRequest(endpoint+path,{createConnection,headers,method:body?'POST':'GET'},res=>{
        let text='';
        res.setEncoding('utf8');
        res.on('error',fail);
        res.on('data',chunk=>{text+=chunk;});
        res.on('end',()=>{
          if(res.statusCode!==200)return fail();
          try{resolve(JSON.parse(text));}catch{fail();}
        });
      });
      req.on('error',fail);
      req.end(body?JSON.stringify(body):undefined);
    });
  }
  async function startAuth(target){
    if(target!==source&&target!==restored)throw new Error('Use a disposable recovery database.');
    await stopAuth();
    await target.sql('create schema if not exists auth authorization supabase_auth_admin;');
    // Only the isolated PostgreSQL loopback interface is available. Signup is
    // automatically confirmed. There is no SMTP, public endpoint or host port.
    const env={
      GOTRUE_API_HOST:'127.0.0.1',GOTRUE_API_PORT:'9999',API_EXTERNAL_URL:endpoint,GOTRUE_SITE_URL:endpoint,
      GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_NAMESPACE:'auth',
      GOTRUE_DB_DATABASE_URL:'postgres://supabase_auth_admin:'+dbPassword+'@127.0.0.1:5432/'+target.db+'?sslmode=disable',
      GOTRUE_JWT_SECRET:secret(),GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',
      GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'true'
    };
    if(closing)throw new Error('Recovery interrupted.');
    auth=docker([...options,'--network=container:'+container,...Object.keys(env).map(key=>'--env='+key),gotrue],
      'Could not start the isolated Supabase Auth container.','',{...process.env,...env}).then(id=>id.trim());
    await auth;
    await ready(()=>request('/health'));
    if(target===restored)restoredKey=env.GOTRUE_JWT_SECRET;
  }
  async function createUser(name='Reader'){
    if(restoredKey)throw new Error('Create fictional accounts only in the source database.');
    const email='reader-'+randomUUID()+'@example.invalid',password=secret();
    const {user}=await request('/signup',{email,password,data:{display_name:name}});
    if(!user?.id||user.email!==email||!user.email_confirmed_at)throw new Error('Fictional user creation failed.');
    fictional.set(user.id,email);
    return {id:user.id,name,email,password};
  }
  function requireFictional({id,email}){
    if(!fictional.has(id)||fictional.get(id)!==email)throw new Error('Use a fictional account created in this rehearsal.');
  }
  function checkSession({id,name,email},{user,access_token}){
    if(!access_token||user?.id!==id||user.email!==email||user.user_metadata?.display_name!==name)
      throw new Error('Recovered sign-in did not match the fictional user.');
    return true;
  }
  async function verifyLogin(actor){
    requireFictional(actor);
    const {email,password}=actor;
    return checkSession(actor,await request('/token?grant_type=password',{email,password}));
  }
  async function verifyEmailCode(actor){
    requireFictional(actor);
    const {id,email}=actor;
    // generate_link can register a missing account. Prove the original row
    // was restored before requesting a code from this isolated Auth instance.
    if(!restoredKey||await restored.sql(`select email from auth.users where id='${id}';`)!==email)
      throw new Error('Email code checks require an existing restored fictional account.');
    const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
    const now=Math.floor(Date.now()/1000);
    const data=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'service_role',iat:now,exp:now+60});
    const bearer=data+'.'+createHmac('sha256',restoredKey).update(data).digest('base64url');
    const link=await request('/admin/generate_link',{email,type:'magiclink'},bearer);
    if(link.id!==id||!/^\d{6,10}$/.test(link.email_otp))throw new Error('Isolated Auth did not issue the expected email code.');
    return checkSession(actor,await request('/verify',{email,token:link.email_otp,type:'email'}));
  }
  process.once('SIGINT',interrupt);
  process.once('SIGTERM',interrupt);
  try{
    await ready(()=>admin.exec(['pg_isready','-q']));
    await admin.sql(`create role supabase_auth_admin login password '${dbPassword}';
      alter role supabase_auth_admin set search_path=auth;
      create database source;
      create database restored;`);
    const result=await rehearse({source,restored,startAuth,stopAuth,createUser,verifyLogin,verifyEmailCode});
    if(closing)throw new Error('Recovery interrupted.');
    return result;
  }finally{
    try{await (closing??=close());}
    finally{
      process.off('SIGINT',interrupt);
      process.off('SIGTERM',interrupt);
    }
  }
}
