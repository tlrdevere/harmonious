// The operator connection is read-only. Restores run only inside recovery-sandbox.
import {randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,readdir} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {createInterface} from 'node:readline';
import {pipeline} from 'node:stream/promises';
import {isDeepStrictEqual} from 'node:util';
import {encryptBackup,withDecryptedBackup} from './backup-encryption.mjs';
import {backupTime} from './backup-status.mjs';

const format='harmonious-postgres-v1',scope='harmonious+auth-users-identities';
const baselineTables=['generation','records','facilitation_grants','facilitation_operations','facilitation_drafts',
  'facilitation_audit','activity_events','activity_recipients','activity_mutes'].map(name=>'public.harmonious_'+name);
// Only reviewed names can reach SQL or pg_dump. Older archives, Worker 73
// and a partly upgraded installation can legitimately have fewer tables.
function inventory(schema){
  const publicTables=[...baselineTables];
  const counters=['public.harmonious_facilitation_audit','public.harmonious_activity_events'];
  if(schema.some(m=>m.name==='member_blocks'))publicTables.push('public.harmonious_blocks');
  if(schema.some(m=>m.name==='community_maps'))publicTables.push(
    'public.harmonious_communities','public.harmonious_community_memberships','public.harmonious_community_maps');
  const membership=schema.some(m=>m.name==='community_membership');
  if(membership)publicTables.push('public.harmonious_community_audit');
  if(schema.some(m=>m.name==='community_workspace'))publicTables.push('public.harmonious_community_records');
  if(schema.some(m=>m.name==='community_questionnaire'))publicTables.push('public.harmonious_community_questionnaires');
  if(schema.some(m=>m.name==='community_conversations')){
    publicTables.push('public.harmonious_community_events','public.harmonious_community_mutes');
    counters.push('public.harmonious_community_events');
  }
  const safety=schema.some(m=>m.name==='community_safety');
  const tables=[...publicTables,'auth.users','auth.identities'];
  // Check these tables and their protections but never archive the rows.
  // A restore must not resurrect resolved reports or pending authorizations.
  const excluded=[];
  if(schema.some(m=>m.name==='member_reports'))excluded.push('public.harmonious_reports');
  if(membership)excluded.push('public.harmonious_community_invitations','public.harmonious_community_transfers');
  // Cutoffs only invalidate codes issued before an unblock. Without those
  // invitations there is no reason to retain this record of the pair.
  if(safety)excluded.push('public.harmonious_community_cutoffs');
  return {publicTables:[...publicTables,...excluded],tables,excluded,counters,sequences:counters.map(table=>table+'_id_seq'),safety};
}
const migrationsDir=new URL('../supabase/migrations/',import.meta.url);
export async function migrations(){
  const files=(await readdir(migrationsDir)).filter(f=>f.endsWith('.sql')).sort();
  return Promise.all(files.map(async file=>{
    const [,version,name]=/^(\d{14})_([a-z0-9_]+)\.sql$/.exec(file);
    return {name,version,sql:(await readFile(new URL(file,migrationsDir),'utf8')).replaceAll('\r\n','\n')};
  }));
}

function requireMatch(condition,message){
  if(!condition)throw new Error(message);
}

// Group row hashes by prefix to keep individual aggregates small. Sorting
// in C order makes the result heap-order independent.
const fingerprint=table=>`(
 select jsonb_build_object('rows',coalesce(sum(n),0),'sha256',
   encode(sha256(convert_to(coalesce(string_agg(digest,'' order by bucket collate "C"),''),'UTF8')),'hex'))
 from (
  select left(h,3) bucket,count(*) n,
   encode(sha256(convert_to(string_agg(h,'' order by h collate "C"),'UTF8')),'hex') digest
  from (select encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') h from ${table} r) rows_to_hash
  group by left(h,3)
 ) buckets
)`;
const seqStats=counters=>`jsonb_build_object(${counters.map(t=>`'${t}',(select jsonb_build_object(
 'last',last_value::text,'called',is_called,'valid',last_value+is_called::int>coalesce((select max(id) from ${t}),0))
 from ${t}_id_seq)`).join(',')})`;
const settings="set timezone='UTC'; set datestyle='ISO, MDY'; set search_path=pg_catalog;";
// Include even empty tables in the column compatibility check. An Auth
// upgrade can change the schema independently of the application migrations.
const columns=tables=>`(select encode(sha256(convert_to(string_agg(jsonb_build_array(
  attrelid::regclass::text,attname,format_type(atttypid,atttypmod),attgenerated,attidentity,attnotnull)::text,
  '' order by attrelid::regclass::text collate "C",attname collate "C"),'UTF8')),'hex')
  from pg_attribute where attnum>0 and not attisdropped and attrelid in (${tables.map(t=>`'${t}'::regclass`).join(',')}))`;
const stats=({tables,counters})=>`jsonb_build_object(
 'tables',jsonb_build_object(${tables.map(t=>`'${t}',${fingerprint(t)}`).join(',')}),
 'sequences',${seqStats(counters)},'columns',${columns(tables)},
 'generation',(select revision::text from public.harmonious_generation where id))`;
const sourceQuery=`
 begin isolation level repeatable read read only;
 ${settings}
 set local row_security=off;
 set local idle_in_transaction_session_timeout='15min';
 select jsonb_build_object(
  'snapshot',pg_export_snapshot(),'server',current_setting('server_version_num'),
  'objects',(select jsonb_agg('public.'||c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p','S') and starts_with(c.relname,'harmonious_')),
  'migrationLog',(select jsonb_agg(jsonb_build_object('version',version,'name',name) order by version)
    from supabase_migrations.schema_migrations),
  'authSupported',not exists(select 1 from auth.identities where provider<>'email')
    and not exists(select 1 from auth.mfa_factors)
    and not exists(select 1 from auth.users where is_sso_user or is_anonymous or phone is not null)
 );`;

function checkStats(data,{tables,counters}){
  requireMatch(/^[0-9a-f]{64}$/.test(data?.columns),'Invalid column signature.');
  requireMatch(data?.tables&&isDeepStrictEqual(Object.keys(data.tables).sort(),[...tables].sort()),'Incomplete table inventory.');
  for(const table of tables){
    const {rows,sha256}=data.tables[table];
    requireMatch(Number.isSafeInteger(rows)&&rows>=0&&/^[0-9a-f]{64}$/.test(sha256),'Invalid table fingerprint.');
  }
  requireMatch(data.tables['public.harmonious_generation'].rows===1&&/^\d+$/.test(data.generation),'Invalid generation.');
  requireMatch(data.sequences&&isDeepStrictEqual(Object.keys(data.sequences).sort(),[...counters].sort()),'Incomplete sequence inventory.');
  for(const table of counters){
    const seq=data.sequences?.[table];
    requireMatch(seq?.valid===true&&typeof seq.called==='boolean'&&/^\d+$/.test(seq.last),'Invalid identity sequence.');
  }
}

export async function validateManifest(meta,{source,label,backupFile}){
  requireMatch(meta?.format===format&&meta.scope===scope&&meta.source===source&&meta.label===label,
    'Wrong backup source or format.');
  requireMatch(new Date(meta.startedAt).toISOString()===meta.startedAt&&/^17\d{4}$/.test(meta.server),'Unsupported backup metadata.');
  if(backupFile)requireMatch(backupTime(basename(backupFile))===meta.startedAt,'Recovery point does not match filename.');
  const local=await migrations();
  requireMatch(Array.isArray(meta.schema)&&meta.schema.length>=22&&meta.schema.length<=local.length,
    'Unsupported database migration history.');
  for(const [i,m] of meta.schema.entries()){
    requireMatch(m.name===local[i].name&&m.sql===local[i].sql&&/^\d{14}$/.test(m.version)
      &&(!i||m.version>meta.schema[i-1].version),'Migration history differs from this checkout.');
  }
  checkStats(meta.stats,inventory(meta.schema));
  // Embedded SQL is for recovery evidence. Execute only the reviewed checkout.
  return local.slice(0,meta.schema.length);
}

function processDone(child){
  // PostgreSQL diagnostics may contain row values, credentials or hostnames.
  child.stderr.resume();
  child.stdin.on('error',()=>{});
  return new Promise(resolve=>{
    child.once('error',()=>resolve(false));
    child.once('close',code=>resolve(code===0));
  });
}

export async function captureBackup({database,keyFile,directory,source,label,afterSnapshot}){
  const startedAt=new Date().toISOString();
  const backupFile=join(directory,`harmonious-${startedAt.replace(/[:.]/g,'-')}-${randomBytes(4).toString('hex')}.hbk`);
  const session=database.spawn(['psql','-XqAt','--no-password','-v','ON_ERROR_STOP=1']);
  const done=processDone(session);
  const lines=createInterface({input:session.stdout});
  let dump;
  try{
    session.stdin.write(sourceQuery+'\n');
    const responses=lines[Symbol.asyncIterator]();
    const {value}=await responses.next();
    requireMatch(value,'Source preflight failed. Check the connection, schema and read permissions.');
    const state=JSON.parse(value);
    requireMatch(state.authSupported,'Review coverage for additional Auth methods before backup.');
    requireMatch(/^[0-9A-Fa-f-]+$/.test(state.snapshot),'Invalid database snapshot.');
    const local=await migrations();
    const objects=inventory(local.slice(0,state.migrationLog.length));
    const {publicTables,tables,sequences}=objects;
    requireMatch(isDeepStrictEqual(state.objects.sort(),[...publicTables,...sequences].sort()),'Unexpected application table or sequence.');
    // Fingerprint only the matching schema and stay in the same exported
    // repeatable-read transaction until the dump completes.
    session.stdin.write('select '+stats(objects)+';\n');
    const data=await responses.next();
    requireMatch(data.value,'Source table verification failed.');
    const schema=state.migrationLog.map((item,i)=>({...item,sql:local[i]?.sql}));
    const metadata={format,scope,source,label,startedAt,server:state.server,stats:JSON.parse(data.value),schema};
    await validateManifest(metadata,{source,label});
    if(afterSnapshot)await afterSnapshot();
    dump=database.spawn(['pg_dump','--no-password','--format=custom','--data-only','--strict-names',
      '--no-owner','--no-privileges','--lock-wait-timeout=15s','--snapshot='+state.snapshot,
      ...[...tables,...sequences].map(t=>'--table='+t)]);
    const dumped=processDone(dump);
    dump.stdin.end();
    const result=await encryptBackup({input:dump.stdout,backupFile,keyFile,metadata,complete:async()=>{
      requireMatch(await dumped,'PostgreSQL dump failed.');
      session.stdin.end('rollback;\n');
      requireMatch(await done,'Source snapshot closed unexpectedly.');
    }});
    return {backupFile,...result};
  }finally{
    lines.close();
    if(!session.stdin.writableEnded)session.stdin.end('rollback;\n');
    if(dump&&dump.exitCode===null)dump.kill();
    await done;
  }
}

// Both databases here are newly initialized by the local sandbox.
// Roles are cluster-wide. The original generation seed is restored with the data.
export async function prepareDatabase(db,schema,{empty=false}={}){
  await db.sql(`
    do $$ begin
      if not exists(select 1 from pg_roles where rolname='service_role') then
        create role anon; create role authenticated; create role service_role bypassrls;
      end if;
    end $$;
    grant usage on schema auth to service_role;
    begin;
    ${schema.map(m=>m.sql).join('\n')}
    ${empty?'delete from public.harmonious_generation where id;':''}
    commit;
  `);
}

// A data-only restore suppresses triggers, including foreign keys. Check all
// actual key pairs explicitly. A map's community and membership must match
// the same parent row. MATCH SIMPLE skips a reference with any null column.
// Retained work deletion goes through one checked entry point. Pin the
// privileged function and private helpers to exact signatures, so another
// overload cannot inherit these exceptions.
const checks=({tables,publicTables,excluded,sequences,safety})=>`
  do $$
  declare fk record; invalid boolean;
  begin
    ${excluded.map(table=>`if exists(select from ${table}) then raise exception 'Restored ${table} is not empty'; end if;`).join('\n')}
    for fk in select c.conrelid::regclass child,c.confrelid::regclass parent,c.confmatchtype,
        string_agg(format('c.%I is not null',ca.attname),' and ') present,
        string_agg(format('c.%I=p.%I',ca.attname,pa.attname),' and ') matches
      from pg_constraint c cross join lateral unnest(c.conkey,c.confkey) k(child_col,parent_col)
      join pg_attribute ca on ca.attrelid=c.conrelid and ca.attnum=k.child_col
      join pg_attribute pa on pa.attrelid=c.confrelid and pa.attnum=k.parent_col
      where c.contype='f' and c.conrelid in (${tables.map(t=>`'${t}'::regclass`).join(',')})
      group by c.oid,c.conrelid,c.confrelid,c.confmatchtype
    loop
      if fk.confmatchtype<>'s' then raise exception 'Unexpected foreign key match type'; end if;
      execute format('select exists(select 1 from %s c where %s and not exists(select 1 from %s p where %s))',
        fk.child,fk.present,fk.parent,fk.matches) into invalid;
      if invalid then raise exception 'Orphaned reference'; end if;
    end loop;
    if exists(select 1 from pg_class where oid in (${publicTables.map(t=>`'${t}'::regclass`).join(',')})
      and (not relrowsecurity or has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
        or has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
        or has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE,REFERENCES')
        or has_any_column_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,REFERENCES')))
      or exists(select 1 from pg_class where oid in (${sequences.map(t=>`'${t}'::regclass`).join(',')})
        and (has_sequence_privilege('anon',oid,'USAGE,SELECT,UPDATE')
          or has_sequence_privilege('authenticated',oid,'USAGE,SELECT,UPDATE')
          or not has_sequence_privilege('service_role',oid,'USAGE')
          or not has_sequence_privilege('service_role',oid,'SELECT')
          or has_sequence_privilege('service_role',oid,'UPDATE')))
      or exists(select 1 from pg_proc where pronamespace='public'::regnamespace and starts_with(proname,'harmonious_')
        and (has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE')
          or ('search_path=""'=any(proconfig)) is not true
          or prosecdef<>(${safety?"oid='public.harmonious_community_retained(uuid,text,jsonb)'::regprocedure":'false'})
          or has_function_privilege('service_role',oid,'EXECUTE')<>(${safety?`oid not in (
            'public.harmonious_community_erase_work(uuid,uuid,boolean)'::regprocedure,
            'public.harmonious_community_fresh_alert()'::regprocedure)`:'true'})))
      ${safety?`or has_column_privilege('service_role','public.harmonious_community_memberships','last_deleted_event','UPDATE')
      or exists(select from pg_class where oid in ('public.harmonious_community_records'::regclass,
          'public.harmonious_community_maps'::regclass,'public.harmonious_community_events'::regclass,
          'public.harmonious_community_memberships'::regclass,'public.harmonious_community_audit'::regclass)
        and has_table_privilege('service_role',oid,'DELETE,TRUNCATE'))
      or not exists(select from pg_trigger where tgrelid='public.harmonious_community_events'::regclass
        and tgfoid='public.harmonious_community_fresh_alert()'::regprocedure and tgenabled='O')
      or not exists(select from pg_trigger where tgrelid='public.harmonious_blocks'::regclass
        and tgfoid='public.harmonious_community_contact_change()'::regprocedure and tgenabled='O')`:''}
      or exists(select 1 from pg_trigger where tgrelid in (${publicTables.map(t=>`'${t}'::regclass`).join(',')}) and tgenabled='D')
      then raise exception 'Application protections not restored'; end if;
  end $$;
`;

// During an upgrade, compare the original data while checking permissions
// against all migrations already applied. A restore always uses one schema.
export async function checkedSnapshotStats(db,schema,dataSchema=schema){
  const scope=inventory(dataSchema);
  const actual=JSON.parse(await db.sql(settings+checks(inventory(schema))+'select '+stats(scope)+';'));
  checkStats(actual,scope);
  return actual;
}

export async function checkRestore({backupFile,keyFile,tempDir,source,label,sandbox}){
  return withDecryptedBackup({backupFile,keyFile,tempDir},async({dumpFile,metadata})=>{
    const schema=await validateManifest(metadata,{source,label,backupFile});
    const db=sandbox.restored;
    await sandbox.startAuth(db);
    await sandbox.stopAuth();
    await prepareDatabase(db,schema,{empty:true});
    const restore=db.spawn(['pg_restore','--no-password','--exit-on-error','--single-transaction','--disable-triggers',
      '--no-owner','--no-privileges','--data-only','--dbname='+db.db]);
    const done=processDone(restore);
    await pipeline(createReadStream(dumpFile),restore.stdin);
    requireMatch(await done,'Isolated restore failed.');
    const actual=await checkedSnapshotStats(db,schema);
    requireMatch(actual.columns===metadata.stats.columns&&isDeepStrictEqual(actual.tables,metadata.stats.tables)
      &&actual.generation===metadata.stats.generation,
      'Restored contents differ from the recovery point.');
    const {counters}=inventory(schema);
    for(const table of counters){
      const before=metadata.stats.sequences[table],after=actual.sequences[table];
      // Sequence changes do not roll back and concurrent writers can advance them.
      requireMatch(BigInt(after.last)+BigInt(after.called)>=BigInt(before.last)+BigInt(before.called),'Sequence moved backwards.');
    }
    return {startedAt:metadata.startedAt,tables:Object.keys(actual.tables).length,sequences:counters.length,migrations:schema.length};
  });
}
