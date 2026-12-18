// Optional end-to-end Worker sign-in rehearsal. Requires Node 24, the local
// Docker socket and two cached images. No bindings, live mail or host ports.
import {execFile,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {Duplex} from 'node:stream';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {AccountAuth} from '../worker/account-auth.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {migrations,prepareDatabase} from './backup-database.mjs';
import {accountKey} from '../dist/account-model.mjs';
import {recoveryStore} from '../tests/recovery-store.mjs';

// Match the pinned recovery-sandbox images. This rehearsal never pulls them.
const postgres='docker.io/library/postgres:17.7-bookworm@sha256:86e0b703649d7a792bd9243ee28afc9d8f7c6b2b5638077c9d6882d4d472bbfd';
const gotrue='docker.io/supabase/gotrue:v2.186.0@sha256:f2112b9289422f205df4ea15b8b550d425ae42528ea54521faa32cc7b62490de';
const local='--host=unix:///var/run/docker.sock',loopback='http://127.0.0.1:9999',run=promisify(execFile);
const options=['run','--detach','--rm','--pull=never','--read-only','--log-driver=none','--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=16m,mode=1777'];
const secret=()=>randomBytes(32).toString('hex');
const email='reader@example.invalid';

// Ignore ambient Docker contexts, proxies, registry credentials and app bindings.
const dockerEnv={PATH:process.env.PATH,HOME:'/nonexistent',DOCKER_CONFIG:'/nonexistent'};
let stage='startup',interrupted=false;
function check(value){
  if(!value||interrupted)throw Error('Check failed');
}
async function docker(args,input='',extra={}){
  const task=run('docker',[local,...args],{timeout:30000,maxBuffer:2*1024*1024,env:{...dockerEnv,...extra}});
  task.child.stdin.on('error',()=>{}); // An early exit also rejects the promise.
  task.child.stdin.end(input);
  return (await task).stdout.trim();
}
async function until(fn){
  for(let i=0;i<80&&!interrupted;i++){
    try{if(await fn())return;}catch{/* Service may still be starting. */}
    await sleep(150);
  }
  throw Error('Timeout');
}
async function remove(id){
  if(!id)return;
  try{await docker(['stop','-t','4',id]);}catch{/* --rm may have already fired. */}
  for(let i=0;i<30;i++){
    if(!(await docker(['ps','-aq','--filter=id='+id])))return;
    await sleep(200);
  }
  throw Error('Cleanup failed');
}

// The pinned PostgreSQL image includes Perl. Two tiny servers on its isolated
// loopback serve the checked-in template and capture mail for one fictional
// recipient. The full message stays in an in-memory pipe, never a Docker log.
async function listener(db,port,source,mailbox){
  let ready=false;
  const child=spawn('docker',[local,'exec','-i',db,'perl'],{env:dockerEnv});
  child.on('error',()=>{ready=false;});
  child.stderr.resume();
  child.stdin.on('error',()=>{});
  child.stdin.end('use strict; use warnings; use IO::Socket::INET; $|=1; $SIG{PIPE}="IGNORE";\n'+
    'my $server=IO::Socket::INET->new(LocalAddr=>"127.0.0.1",LocalPort=>'+port+',Proto=>"tcp",Listen=>8,ReuseAddr=>1) or die;\n'+
    'print "ready\\n";\n'+source);
  createInterface({input:child.stdout}).on('line',line=>{
    if(line==='ready')ready=true;
    if(line==='signup-template'||line==='magic-template')mailbox.templates.add(line);
    if(line.startsWith('message:'))mailbox.messages.push(Buffer.from(line.slice(8),'hex').toString());
  });
  await until(()=>ready);
}
async function startMailbox(db){
  const mailbox={messages:[],templates:new Set()};
  const template=await readFile(new URL('../supabase/templates/magic-link.html',import.meta.url));
  await listener(db,18180,'my $body=pack("H*","'+template.toString('hex')+'");\n'+String.raw`
    while(my $c=$server->accept()){
      $c->autoflush(1);
      my $first=<$c>;
      while(<$c>){last if /^\r?$/;}
      print $c "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Length: ".length($body)."\r\nConnection: close\r\n\r\n".$body;
      close $c; print "$1\n" if $first =~ m{^GET /(signup-template|magic-template) };
    }
  `,mailbox);
  await listener(db,12525,String.raw`
    while(my $c=$server->accept()){
      $c->autoflush(1);
      print $c "220 mail.example.invalid ESMTP\r\n";
      while(my $line=<$c>){
        if($line=~/^(EHLO|HELO)/i){ print $c "250-mail.example.invalid\r\n250-8BITMIME\r\n250 AUTH PLAIN\r\n"; }
        elsif($line=~/^AUTH PLAIN/i){ print $c "235 Accepted\r\n"; }
        elsif($line=~/^RCPT TO:/i && $line!~/^RCPT TO:\s*<reader\@example\.invalid>/i){ print $c "550 Invalid recipient\r\n"; }
        elsif($line=~/^(MAIL FROM:|RCPT TO:|RSET|NOOP)/i){ print $c "250 OK\r\n"; }
        elsif($line=~/^DATA/i){
          print $c "354 Go ahead\r\n";
          my $msg="";
          while(my $data=<$c>){ last if $data=~/^\.\r?\n$/; $msg.=$data; die if length($msg)>65536; }
          print "message:".unpack("H*",$msg)."\n";
          print $c "250 Stored\r\n";
        } elsif($line=~/^QUIT/i){print $c "221 Bye\r\n"; last;}
        else{ print $c "500 Unknown command\r\n"; }
      }
      close $c;
    }
  `,mailbox);
  return mailbox;
}

// The HTTP parser receives GoTrue replies exclusively through docker exec inside the isolated namespace.
function transport(authContainer,path,options={}){
  return new Promise((resolve,reject)=>{
    const createConnection=()=>{
      const child=spawn('docker',[local,'exec','-i',authContainer,'nc','-n','-w','6','127.0.0.1','9999'],{timeout:10000,env:dockerEnv});
      child.on('error',reject);child.stderr.resume();
      return Duplex.from({readable:child.stdout,writable:child.stdin});
    };
    const req=httpRequest(loopback+path,{createConnection,headers:{Connection:'close',...options.headers},method:options.method||'GET'},res=>{
      let text=''; res.setEncoding('utf8'); res.on('error',reject);
      res.on('data',chunk=>{text+=chunk;});
      res.on('end',()=>resolve(new Response(text||null,{status:res.statusCode,headers:res.headers})));
    });
    req.on('error',reject);req.end(options.body);
  });
}

async function withSandbox(test){
  let db,authContainer;
  try{
    const password=secret();
    stage='isolated PostgreSQL';
    db=await docker([...options,'--network=none','--user=postgres','--tmpfs=/var/lib/postgresql/data:rw,nosuid,nodev,noexec,size=512m,mode=1777','--entrypoint=sh',postgres,'-c',
      'initdb -D "$PGDATA/db" --auth-local=peer --auth-host=scram-sha-256 >/dev/null && exec postgres -D "$PGDATA/db" -k /tmp -c listen_addresses=127.0.0.1']);
    const exec=['exec','-i','-e','PGHOST=/tmp','-e','PGUSER=postgres',db];
    await until(async()=>{await docker([...exec,'pg_isready','-q']);return true;});
    await docker([...exec,'psql','-XqAt','-v','ON_ERROR_STOP=1'],'create role supabase_auth_admin login password \''+password+'\';alter role supabase_auth_admin set search_path=auth;create schema auth authorization supabase_auth_admin;');
    stage='isolated mail sink and template HTTP server';
    const mailbox=await startMailbox(db);
    stage='isolated Auth service';
    const settings={GOTRUE_API_HOST:'127.0.0.1',GOTRUE_API_PORT:'9999',API_EXTERNAL_URL:loopback,GOTRUE_SITE_URL:loopback,
      GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_NAMESPACE:'auth',GOTRUE_DB_DATABASE_URL:'postgres://supabase_auth_admin:'+password+'@127.0.0.1:5432/postgres?sslmode=disable',
      GOTRUE_JWT_SECRET:secret(),GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',
      GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'false',
      GOTRUE_SMTP_HOST:'127.0.0.1',GOTRUE_SMTP_PORT:'12525',GOTRUE_SMTP_ADMIN_EMAIL:'sender@example.invalid',GOTRUE_SMTP_SENDER_NAME:'Harmonious',
      GOTRUE_MAILER_TEMPLATES_CONFIRMATION:'http://127.0.0.1:18180/signup-template',GOTRUE_MAILER_TEMPLATES_MAGIC_LINK:'http://127.0.0.1:18180/magic-template',
      GOTRUE_SMTP_MAX_FREQUENCY:'1s'};
    authContainer=await docker([...options,'--network=container:'+db,...Object.keys(settings).map(k=>'--env='+k),gotrue],'',settings);
    await until(async()=> (await transport(authContainer,'/health')).ok);
    stage='prepare migrated store';
    const database={sql:input=>docker([...exec,'psql','-XqAt','-v','ON_ERROR_STOP=1'],input)};
    const schema=await migrations();
    await prepareDatabase(database,schema);
    await test({authContainer,mailbox,store:recoveryStore(database)});
    return schema.length;
  }finally{
    try{
      try{await remove(authContainer);}finally{await remove(db);}
    }catch{
      stage='temporary container cleanup';
      throw Error('Cleanup failed');
    }
  }
}

// GoTrue sends a single HTML part, either base64 or quoted-printable.
function extractCode(message){
  const raw=message.slice(message.indexOf('\r\n\r\n')+4);
  const html=/content-transfer-encoding:\s*base64/i.test(message)
    ?Buffer.from(raw,'base64').toString()
    :raw.replace(/=\r?\n/g,'').replace(/=([\da-f]{2})/ig,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
  const code=html.match(/>([0-9]{6,10})<\/p>/)?.[1];
  check(code&&html.includes('Your Harmonious sign-in code')&&!html.includes('{{ .Token }}'));
  return code;
}

async function rehearse(mode,{authContainer,mailbox,store}){
  const env={APP_ORIGIN:'https://app.example.invalid',SUPABASE_URL:'https://provider.example.invalid',
    SUPABASE_PUBLISHABLE_KEY:'fixture',SUPABASE_SECRET_KEY:'server-fixture',SIGNUP_MODE:mode};
  if(mode==='invite')env.BETA_INVITE_EMAILS=email;
  let otpRequests=0,rejectedCode=false,rejectedRefresh=false;
  const auth=new AccountAuth(env,async(url,options)=>{
    const target=new URL(url);
    check(target.origin===env.SUPABASE_URL&&target.pathname.startsWith('/auth/v1/'));
    const path=target.pathname.slice('/auth/v1'.length)+target.search;
    if(path==='/otp')otpRequests++;
    const res=await transport(authContainer,path,options);
    if(path==='/verify'&&!res.ok)rejectedCode=(await res.clone().json()).error_code==='otp_expired';
    if(path==='/token?grant_type=refresh_token')rejectedRefresh=[400,401,403].includes(res.status);
    return res;
  });
  async function api(path,body,cookie='',status=200){
    const request=new Request(env.APP_ORIGIN+'/api/'+path,{method:body===undefined?'GET':path==='workspace'?'PUT':'POST',
       headers:{origin:env.APP_ORIGIN,'content-type':'application/json',cookie},body:JSON.stringify(body)});
    const res=await handleAccountAPI(request,env,{auth,store});
    if(res.status!==status){stage+=' (HTTP '+res.status+')';throw Error('Wrong response');}
    return {data:await res.json(),cookies:res.headers.getSetCookie()};
  }

  async function expectRejection(code){
    rejectedCode=false;
    const result=await api('auth/verify',{email,code},'',400);
    check(result.cookies.length===0&&rejectedCode);
  }
  async function expectRevoked(refresh){
    // A missing cookie would also produce a null actor. Require a real denial
    // from Auth. Already issued access tokens may live until their expiry.
    rejectedRefresh=false;
    const {data}=await api('session',undefined,refresh);
    check(data.actor===null&&rejectedRefresh);
  }
  async function enter(intent){
    stage=intent+' code request';
    await api('auth/code',{intent,email,...(intent==='signup'?{name:'Robin'}:{})});
    stage=intent+' SMTP receipt';
    await until(()=>mailbox.messages.length===1);
    stage=intent+' template rendering';
    await until(()=>mailbox.templates.has(intent==='signup'?'signup-template':'magic-template'));
    const code=extractCode(mailbox.messages.shift());
    stage=intent+' incorrect code rejection';
    await expectRejection((code[0]==='9'?'4':'9')+code.slice(1));
    stage=intent+' code verification';
    const {data,cookies}=await api('auth/verify',{email,code});
    check(data.signedIn&&cookies.length===2&&cookies.every(c=>c.startsWith('__Host-')&&c.includes('Secure')&&c.includes('HttpOnly')));
    const cookie=cookies.map(c=>c.split(';')[0]).join('; ');
    const refresh=cookies.find(c=>c.startsWith('__Host-harmonious-refresh=')).split(';')[0];
    stage=intent+' replay rejection';
    await expectRejection(code);
    stage=intent+' session';
    const {actor}= (await api('session',undefined,cookie)).data;
    check(actor?.name==='Robin'&&actor.id&&!actor.email);
    return {actor,cookie,refresh};
  }

  stage='signed-out session';
  const signedOut=(await api('session')).data;
  check(signedOut.configured&&signedOut.signup.mode===mode&&signedOut.actor===null);
  if(mode==='invite'){
    stage='uninvited signup denial before mail';
    await api('auth/code',{intent:'signup',email:'outside@example.invalid',name:'Visitor'},'',403);
    check(otpRequests===0);
  }
  const first=await enter('signup');
  stage='private starter map';
  const {workspace,revisions}=(await api('workspace',undefined,first.cookie)).data;
  const map=workspace.maps.find(m=>m.ownerId===first.actor.id);
  check(map&&map.visibility==='private');
  const name='Fictional sign-in check';
  stage='private map save';
  const expectedRevision=revisions[accountKey('map',map.id)];
  await api('workspace',{changes:[{kind:'map',id:map.id,expectedRevision,value:{...map,name}}]},first.cookie);
  await sleep(1300); // GoTrue's local resend interval is one second.
  const second=await enter('signin');
  stage='same identity';
  check(first.actor.id===second.actor.id&&otpRequests===2&&mailbox.messages.length===0);
  stage='reopen saved private map on second session';
  const reopened=(await api('workspace',undefined,second.cookie)).data;
  check(reopened.workspace.maps.some(m=>m.id===map.id&&m.ownerId===second.actor.id&&m.name===name&&m.visibility==='private'));
  stage='sign out other sessions';
  check((await api('auth/signout-others',{actorId:second.actor.id},second.cookie)).data.signedOutOthers);
  stage='revoked refresh denial';
  await expectRevoked(first.refresh);
  stage='active session survives';
  check((await api('session',undefined,second.cookie)).data.actor?.id===second.actor.id);
  stage='logout';
  await api('auth/logout',{},second.cookie);
  await expectRevoked(second.refresh);
}

async function main(args){
  if(args.length>1||args.length&&!['--invite','--public','--help'].includes(args[0])){
    console.error('Usage: node scripts/rehearse-signin.mjs [--invite|--public|--help]');
    process.exitCode=2;
    return;
  }
  if(args[0]==='--help'){
    console.log('Run both offline sign-in rehearsals, or select --invite or --public. Requires cached Docker images:');
    console.log(postgres+'\n'+gotrue);
    return;
  }
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{interrupted=true;});
  // Fail closed if the Worker ever bypasses the injected transport.
  globalThis.fetch=async()=>{throw Error('External fetch disabled');};
  try{
    stage='local Docker socket and cached images (run with --help for digests)';
    for(const image of [postgres,gotrue])await docker(['image','inspect','--format={{.Id}}',image]);
    for(const mode of args.length?[args[0].slice(2)]:['invite','public']){
      if(interrupted)throw Error('Interrupted');
      console.log('Rehearsing offline '+mode+' signup and sign-in.');
      const count=await withSandbox(sandbox=>rehearse(mode,sandbox));
      console.log('PASS '+mode+' ('+count+' migrations). Two local emails, wrong and reused codes rejected, private edit recovered, refresh revoked, logout and cleanup.');
    }
  }catch{
    // Never print subprocess output, request bodies, codes, session tokens or provider errors.
    console.error(interrupted?'Sign-in rehearsal interrupted.':'Sign-in rehearsal failed at '+stage+'.');
    process.exitCode=1;
  }
}
if(import.meta.main)await main(process.argv.slice(2));
