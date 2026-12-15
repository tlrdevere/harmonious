import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {migrations} from '../scripts/backup-database.mjs';

// Model repository grants and, before the corrective migration, simulate
// broader sequence grants from a hosted installation.
const tableRights={
  records:'INSERT SELECT UPDATE',generation:'INSERT SELECT UPDATE',
  facilitation_grants:'INSERT SELECT UPDATE',facilitation_drafts:'INSERT SELECT UPDATE',
  facilitation_operations:'INSERT SELECT',facilitation_audit:'INSERT SELECT',
  activity_events:'INSERT SELECT',activity_recipients:'INSERT SELECT',activity_mutes:'DELETE INSERT SELECT'
};
const sequences=['harmonious_activity_events_id_seq','harmonious_facilitation_audit_id_seq'];
const db=new PGlite();
const rows=async sql=>(await db.query(sql)).rows;
const objects=`relnamespace='public'::regnamespace and starts_with(relname,'harmonious_')`;
const browserRoles="(values ('anon'::name),('authenticated'::name)) roles(who)";
async function checkPermissions(stage){
  const tables=await rows(`
    select relname, relrowsecurity,
      (select string_agg(priv,' ' order by priv) from unnest(array[
        'DELETE','INSERT','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']) priv
        where has_table_privilege('service_role',oid,priv)) worker,
      exists(select from ${browserRoles}
        where has_table_privilege(who,oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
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
    create schema auth; create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);`);
  const schema=await migrations();
  const start=schema.findIndex(m=>m.name==='questionnaire_consent');
  assert.equal(start,21);
  let functions;
  assert(schema.some(m=>m.name==='sequence_permissions'));
  for(const [index,m] of schema.entries()){
    if(m.name==='sequence_permissions'){
      await db.exec(`grant all on sequence public.harmonious_facilitation_audit_id_seq to public,anon,authenticated;
        grant update on sequence public.harmonious_facilitation_audit_id_seq,
          public.harmonious_activity_events_id_seq to service_role;`);
    }
    await db.exec(m.sql);
    if(index>=start)functions=await checkPermissions(m.name);
  }
  for(const name of ['snapshot','commit','activity','facilitate','account_snapshot','activity_snapshot',
    'facilitation_snapshot','profile_names','commit_independent']){
    assert(functions.has('harmonious_'+name),name);
  }
}finally{await db.close();}
