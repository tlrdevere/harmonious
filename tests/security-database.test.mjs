import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {checkedSnapshotStats,migrations} from '../scripts/backup-database.mjs';

// Model repository grants and simulate hosted defaults immediately before
// each permission correction.
const tableRights={
  records:'INSERT SELECT UPDATE',generation:'INSERT SELECT UPDATE',
  facilitation_grants:'INSERT SELECT UPDATE',facilitation_drafts:'INSERT SELECT UPDATE',
  facilitation_operations:'INSERT SELECT',facilitation_audit:'INSERT SELECT',
  activity_events:'INSERT SELECT',activity_recipients:'INSERT SELECT',activity_mutes:'DELETE INSERT SELECT'
};
const sequences=['harmonious_activity_events_id_seq','harmonious_facilitation_audit_id_seq'];
const originalTables=Object.keys(tableRights).map(name=>'public.harmonious_'+name);
const db=new PGlite();
const rows=async sql=>(await db.query(sql)).rows;
const objects=`relnamespace='public'::regnamespace and starts_with(relname,'harmonious_')`;
const browserRoles="(values ('anon'::name),('authenticated'::name)) roles(who)";

// The nine Phase 4 upgrades and Phase 5A are schema-only.
// Catch even an accidental write that matches zero rows.
// These triggers exist in the disposable test database during DDL only.
async function checkSchemaOnlyUpgrade(migration,first){
  // Include every existing table at this step, including blocks and reports.
  const protectedTables=[...Object.keys(tableRights).map(name=>'public.harmonious_'+name),'auth.users','auth.identities'];
  await db.exec('begin');
  try{
    await db.exec(`create function public.fixture_reject_write() returns trigger language plpgsql as $$
      begin raise exception 'Unexpected write during upgrade to %',tg_table_name; end $$;
      ${protectedTables.map(table=>`create trigger fixture_no_write
        before insert or update or delete or truncate on ${table}
        for each statement execute function public.fixture_reject_write();`).join('\n')}`);
    if(first||migration.name==='community_maps'){
      for(const table of protectedTables){
        await db.exec('savepoint probe');
        await assert.rejects(db.exec('delete from '+table+' where false'),/Unexpected write during upgrade/);
        await db.exec('rollback to probe; release savepoint probe');
      }
    }
    await db.exec(migration.sql);
    const [guards]=await rows("select count(*)::int as n from pg_trigger where tgname='fixture_no_write' and tgenabled='O'");
    assert.equal(guards.n,protectedTables.length,migration.name);
    await db.exec(protectedTables.map(table=>'drop trigger fixture_no_write on '+table+';').join('\n')+
      'drop function public.fixture_reject_write(); commit');
  }catch(error){
    await db.exec('rollback');
    throw error;
  }
}

async function checkPermissions(stage){
  const tables=await rows(`
    select relname, relrowsecurity,
      (select string_agg(priv,' ' order by priv) from unnest(array[
        'DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']) priv
        where has_table_privilege('service_role',oid,priv)) worker,
      exists(select from ${browserRoles}
        where has_table_privilege(who,oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
           or has_any_column_privilege(who,oid,'SELECT,INSERT,UPDATE,REFERENCES')) browser
    from pg_class where ${objects} and relkind in ('r','p','v','m','f')`);
  assert.deepEqual(tables.map(t=>t.relname).sort(),Object.keys(tableRights).map(t=>'harmonious_'+t).sort(),stage);
  for(const table of tables){
    const label=stage+' '+table.relname;
    assert.equal(table.relrowsecurity,true,label);
    assert.equal(table.browser,false,label);
    assert.equal(table.worker,tableRights[table.relname.slice('harmonious_'.length)],label);
  }
  // Table-level grants alone cannot describe per-column read/modify access.
  const fields=await rows(`
    select attname from pg_attribute
    where attrelid='public.harmonious_activity_recipients'::regclass and attnum>0 and not attisdropped
      and has_column_privilege('service_role',attrelid,attnum,'UPDATE') order by attname`);
  assert.deepEqual(fields.map(f=>f.attname),['read_at','suppressed'],stage);
  if(tableRights.community_maps){
    const communityFields=await rows(`
      select t.relname,
        array_agg(attname::text order by attname) filter(where has_column_privilege('service_role',t.oid,attnum,'UPDATE')) updates,
        has_any_column_privilege('service_role',t.oid,'INSERT') inserts,
        has_any_column_privilege('service_role',t.oid,'REFERENCES') refs
      from pg_class t join pg_attribute a on a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
      where t.relnamespace='public'::regnamespace and t.relkind='r' and starts_with(t.relname,'harmonious_communit')
      group by t.oid,t.relname order by t.relname`);
    assert.deepEqual(communityFields,[
      {relname:'harmonious_communities',updates:['revision'],inserts:false,refs:false},
      {relname:'harmonious_community_maps',updates:['content','revision','visibility'],inserts:true,refs:false},
      {relname:'harmonious_community_memberships',updates:['permission_revision'],inserts:false,refs:false}
    ],stage);
  }
  const identity=await rows(`
    select attname from pg_attribute where attrelid='auth.users'::regclass and attnum>0
      and has_column_privilege('service_role',attrelid,attnum,'SELECT')`);
  assert.deepEqual(identity.map(f=>f.attname),['id'],stage);

  const counters=await rows(`
    select relname, exists(select from ${browserRoles}
        where has_sequence_privilege(who,oid,'USAGE,SELECT,UPDATE')) browser,
      has_sequence_privilege('service_role',oid,'USAGE') and has_sequence_privilege('service_role',oid,'SELECT')
        and not has_sequence_privilege('service_role',oid,'UPDATE') worker
    from pg_class where ${objects} and relkind='S' order by relname`);
  assert.deepEqual(counters,sequences.map(relname=>({relname,browser:false,worker:true})),stage);

  const functions=await rows(`
    select oid::regprocedure::text signature,proname,prosecdef,proconfig,
      exists(select from ${browserRoles} where has_function_privilege(who,oid,'EXECUTE')) browser,
      has_function_privilege('service_role',oid,'EXECUTE') worker
    from pg_proc where pronamespace='public'::regnamespace and starts_with(proname,'harmonious_')`);
  for(const fn of functions){
    const label=stage+' '+fn.signature;
    assert.equal(fn.prosecdef,false,label);
    assert(fn.proconfig?.includes('search_path=""'),label);
    assert.equal(fn.browser,false,label);
    assert.equal(fn.worker,true,label);
  }
  console.log(stage+' passed for '+tables.length+' tables, '+counters.length+' sequences and '+functions.length+' functions.');
  return new Set(functions.map(f=>f.proname));
}

try{
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);
    create table auth.identities(id uuid primary key,user_id uuid references auth.users);`);
  const schema=await migrations();
  const start=schema.findIndex(m=>m.name==='questionnaire_consent');
  assert.equal(start,21);
  let functions;
  assert(schema.some(m=>m.name==='sequence_permissions'));
  const end=schema.findIndex(m=>m.name==='service_table_permissions');
  assert.equal(end-start,9);
  const community=schema.findIndex(m=>m.name==='community_maps');
  assert.equal(community,end+1);
  for(const [index,m] of schema.entries()){
    if(m.name==='member_blocks'){
      // New safety tables should also be private when a host grants wide
      // default privileges to API roles before a migration runs.
      await db.exec('alter default privileges in schema public grant all on tables to anon,authenticated,service_role');
    }
    if(m.name==='sequence_permissions'){
      await db.exec(`grant all on sequence public.harmonious_facilitation_audit_id_seq to public,anon,authenticated;
        grant update on sequence public.harmonious_facilitation_audit_id_seq,
          public.harmonious_activity_events_id_seq to service_role;`);
    }
    if(m.name==='service_table_permissions'){
      await db.exec('grant all privileges on table '+originalTables.join(',')+' to service_role');
      const [before]=await rows(`select has_table_privilege('service_role',
        'public.harmonious_records','TRUNCATE') as truncate_records,
        has_column_privilege('service_role','public.harmonious_activity_recipients',
          'recipient_id','UPDATE') as change_recipient`);
      assert(before.truncate_records&&before.change_recipient);
    }
    if(index>start && index<=community)await checkSchemaOnlyUpgrade(m,index===start+1);
    else await db.exec(m.sql);
    if(m.name==='member_blocks')tableRights.blocks='DELETE INSERT SELECT';
    if(m.name==='member_reports')tableRights.reports='DELETE INSERT SELECT';
    if(index===community)Object.assign(tableRights,{
      communities:'SELECT',community_memberships:'SELECT',community_maps:'INSERT SELECT'
    });
    if(index>=start)functions=await checkPermissions(m.name);
    if(index===start||m.name==='member_blocks'||m.name==='member_reports'||index===community){
      // Exercise the restore checker on each supported table layout without
      // opening a database connection or creating an actual backup.
      const sandbox={async sql(sql){
        try{
          const results=await db.exec('begin;'+sql);
          return JSON.stringify(results.at(-1).rows[0].jsonb_build_object);
        }finally{await db.exec('rollback;');}
      }};
      const applied=schema.slice(0,index+1);
      const snapshot=await checkedSnapshotStats(sandbox,applied);
      const archived=Object.keys(tableRights).filter(table=>table!=='reports');
      assert.deepEqual(Object.keys(snapshot.tables).sort(),
        [...archived.map(table=>'public.harmonious_'+table),'auth.users','auth.identities'].sort());
      if(m.name==='member_reports'){
        const people=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
        await db.query('insert into auth.users(id) values($1),($2),($3)',people);
        await db.query(`insert into public.harmonious_reports(reporter_id,author_id,admin_id,fingerprint,evidence)
          values($1,$2,$3,repeat('0',64),'{}')`,people);
        await assert.rejects(checkedSnapshotStats(sandbox,applied),/report queue is not empty/);
        await db.query('delete from auth.users where id in ($1,$2,$3)',people);
        await checkedSnapshotStats(sandbox,applied); // Auth FK removed the evidence.
      }
      if(index===community){
        // Both memberships and both communities exist. A data-only restore
        // with triggers disabled must still detect a mismatched pair.
        const actor=crypto.randomUUID(),oak=crypto.randomUUID(),river=crypto.randomUUID();
        const first=crypto.randomUUID(),second=crypto.randomUUID();
        await db.query('insert into auth.users(id) values($1)',[actor]);
        await db.query("insert into harmonious_communities(id,name) values($1,'Oak'),($2,'River')",[oak,river]);
        await db.query(`insert into harmonious_community_memberships(id,community_id,account_id,role)
          values($1,$2,$5,'owner'),($3,$4,$5,'owner')`,[first,oak,second,river,actor]);
        const content={name:'Fictional map',nodes:[{id:crypto.randomUUID(),frame:'status',title:'Fictional claim'}]};
        await db.query(`insert into harmonious_community_maps(id,community_id,membership_id,visibility,content)
          values(gen_random_uuid(),$1,$2,'private',$3)`,[oak,first,JSON.stringify(content)]);
        await checkedSnapshotStats(sandbox,applied);
        const crossed={sql:sql=>sandbox.sql(`set local session_replication_role=replica;
          update harmonious_community_maps set membership_id='${second}' where community_id='${oak}';
          set local session_replication_role=origin;`+sql)};
        await assert.rejects(checkedSnapshotStats(crossed,applied),/Orphaned reference/);
        await checkedSnapshotStats(sandbox,applied); // The corruption rolled back.
      }
    }
  }
  for(const name of ['snapshot','commit','activity','facilitate','account_snapshot','activity_snapshot',
    'facilitation_snapshot','profile_names','commit_independent','block','block_state','report','can_review','purge_reports',
    'community_maps','community_commit']){
    assert(functions.has('harmonious_'+name),name);
  }
}finally{await db.close();}
