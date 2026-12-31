import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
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
const retained='harmonious_community_retained(uuid,text,jsonb)';
const privateHelpers=['harmonious_community_erase_work(uuid,uuid,boolean)','harmonious_community_fresh_alert()'];

// Operator queries must distinguish the reviewed schemas and detect excess access.
const compareSchema=await readFile(new URL('../docs/post-roadmap/schema-comparison.sql',import.meta.url),'utf8');
const compareGrants=await readFile(new URL('../docs/post-roadmap/permission-comparison.sql',import.meta.url),'utf8');
async function grantDrift(){
  const result=await rows(compareGrants);
  assert.equal(result.length,11);
  return result.filter(row=>!row.browser_denied||!row.service_matches||!row.columns_match).map(row=>row.name);
}

// These upgrades must change only the schema. Fictional members are provisioned separately.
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
    if(first||migration.name.startsWith('community_')){
      for(const table of protectedTables){
        await db.exec('savepoint probe');
        await assert.rejects(db.exec('delete from '+table+' where false'),/Unexpected write during upgrade/);
        await db.exec('rollback to probe; release savepoint probe');
      }
    }
    // Compare the original columns of both populated 5A communities across
    // each subsequent community migration.
    const priorData=`select c.id,c.name,c.status,c.revision,
        to_jsonb(m)-'last_deleted_event'-'fictional_name' as member,to_jsonb(a) as map
      from harmonious_communities c join harmonious_community_memberships m on m.community_id=c.id
      left join harmonious_community_maps a on a.membership_id=m.id order by c.id,m.id,a.id`;
    const before=tableRights.community_maps?await rows(priorData):null;
    await db.exec(migration.sql);
    if(before)assert.deepEqual(await rows(priorData),before,migration.name);
    if(migration.name==='community_safety'){
      assert.deepEqual(await rows('select id from harmonious_community_memberships where last_deleted_event is not null'),[]);
    }
    if(migration.name==='community_test_members'){
      assert.deepEqual(await rows('select id from harmonious_community_memberships where fictional_name is not null'),[]);
    }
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
    const updates={
      communities:['revision'],community_maps:['content','revision','visibility'],community_memberships:['permission_revision']
    };
    if(tableRights.community_invitations)Object.assign(updates,{
      communities:['revision','status'],community_memberships:['ended_at','permission_revision','role'],
      community_invitations:['status'],community_audit:null,community_transfers:null
    });
    if(tableRights.community_records)updates.community_records=['content','revision'];
    if(tableRights.community_questionnaires)updates.community_questionnaires=['enabled','last_request','revision','version'];
    if(tableRights.community_events)Object.assign(updates,{community_events:['read_at','suppressed'],community_mutes:null});
    if(tableRights.community_cutoffs)updates.community_cutoffs=['ended_at'];
    assert.deepEqual(communityFields,Object.keys(updates).sort().map(name=>({
      relname:'harmonious_'+name,updates:updates[name],inserts:tableRights[name].includes('INSERT'),refs:false
    })),stage);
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
  const safety=!!tableRights.community_cutoffs;
  if(safety){
    for(const signature of [retained,...privateHelpers]){
      assert(functions.some(fn=>fn.signature===signature),signature);
    }
  }
  for(const fn of functions){
    const label=stage+' '+fn.signature;
    assert.equal(fn.prosecdef,safety&&fn.signature===retained,label);
    assert(fn.proconfig?.includes('search_path=""'),label);
    assert.equal(fn.browser,false,label);
    assert.equal(fn.worker,!safety||!privateHelpers.includes(fn.signature),label);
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
  const membership=schema.findIndex(m=>m.name==='community_membership');
  assert.equal(membership,community+1);
  const workspace=schema.findIndex(m=>m.name==='community_workspace');
  assert.equal(workspace,membership+1);
  const questionnaire=schema.findIndex(m=>m.name==='community_questionnaire');
  assert.equal(questionnaire,workspace+1);
  const conversations=schema.findIndex(m=>m.name==='community_conversations');
  assert.equal(conversations,questionnaire+1);
  const safety=schema.findIndex(m=>m.name==='community_safety');
  assert.equal(safety,conversations+1);
  const versions=schema.findIndex(m=>m.name==='questionnaire_versions');
  assert.equal(versions,safety+1);
  const inquiries=schema.findIndex(m=>m.name==='inquiry_checks');
  assert.equal(inquiries,versions+1);
  const privateSaves=schema.findIndex(m=>m.name==='community_private_saves');
  assert.equal(privateSaves,inquiries+1);
  const testMembers=schema.findIndex(m=>m.name==='community_test_members');
  assert.equal(testMembers,privateSaves+1);
  const reviewed=[start,privateSaves,testMembers];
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
      assert.deepEqual(await grantDrift(),['activity_events_id_seq','facilitation_audit_id_seq']);
    }
    if(m.name==='service_table_permissions'){
      await db.exec('grant all privileges on table '+originalTables.join(',')+' to service_role');
      const [before]=await rows(`select has_table_privilege('service_role',
        'public.harmonious_records','TRUNCATE') as truncate_records,
        has_column_privilege('service_role','public.harmonious_activity_recipients',
          'recipient_id','UPDATE') as change_recipient`);
      assert(before.truncate_records&&before.change_recipient);
      assert.equal((await grantDrift()).length,9);
    }
    if(index===conversations){
      await db.exec('alter default privileges in schema public grant all on sequences to anon,authenticated,service_role');
    }
    if(index===safety){
      await db.exec('alter default privileges in schema public grant execute on functions to anon,authenticated,service_role');
    }
    if(index>start && index<=testMembers)await checkSchemaOnlyUpgrade(m,index===start+1);
    else await db.exec(m.sql);
    if(m.name==='member_blocks')tableRights.blocks='DELETE INSERT SELECT';
    if(m.name==='member_reports')tableRights.reports='DELETE INSERT SELECT';
    if(index===community)Object.assign(tableRights,{
      communities:'SELECT',community_memberships:'SELECT',community_maps:'INSERT SELECT'
    });
    if(index===membership)Object.assign(tableRights,{
      communities:'INSERT SELECT',community_memberships:'INSERT SELECT',community_invitations:'INSERT SELECT',
      community_transfers:'DELETE INSERT SELECT',community_audit:'INSERT SELECT'
    });
    if(index===workspace)tableRights.community_records='INSERT SELECT';
    if(index===questionnaire)tableRights.community_questionnaires='INSERT SELECT';
    if(index===conversations){
      Object.assign(tableRights,{community_events:'INSERT SELECT',community_mutes:'DELETE INSERT SELECT'});
      sequences.push('harmonious_community_events_id_seq');
      sequences.sort();
    }
    if(index===safety)tableRights.community_cutoffs='DELETE INSERT SELECT';
    if(index>=start)functions=await checkPermissions(m.name);
    if(reviewed.includes(index)||index===end||m.name==='sequence_permissions')assert.deepEqual(await grantDrift(),[]);
    if(reviewed.includes(index)){
      const catalog=await rows(compareSchema);
      assert.equal(catalog.length,8);
      for(const stage of reviewed){
        assert.equal(catalog.every(group=>group['matches_'+(stage+1)]),stage===index,m.name);
      }
    }
    if(index===privateSaves||index===testMembers){
      // Both migrations correct direct grants. Membership in another role
      // can still supply privileges, including on just one column.
      await db.exec(`begin;
        create role fixture_reader;
        grant usage on sequence public.harmonious_facilitation_audit_id_seq to fixture_reader;
        grant fixture_reader to authenticated;
        create role fixture_service;
        grant truncate on public.harmonious_records to fixture_service;
        grant update (recipient_id) on public.harmonious_activity_recipients to fixture_service;
        grant fixture_service to service_role;`);
      assert.deepEqual(await grantDrift(),['activity_recipients','facilitation_audit_id_seq','records']);
      // Detect changes to existing definitions even when counts match.
      await db.exec('alter table public.harmonious_records disable row level security');
      assert.deepEqual((await rows(compareSchema)).filter(group=>!group['matches_'+(index+1)]).map(group=>group.kind),['tables']);
      await db.exec('rollback');
      assert.deepEqual(await grantDrift(),[]);
    }
    if(index===start||m.name==='member_blocks'||m.name==='member_reports'||index>=community){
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
      assert.deepEqual(Object.keys(snapshot.sequences).sort(),sequences.map(name=>'public.'+name.replace(/_id_seq$/,'')));
      const excluded=['reports','community_invitations','community_transfers','community_cutoffs'];
      const archived=Object.keys(tableRights).filter(table=>!excluded.includes(table));
      assert.deepEqual(Object.keys(snapshot.tables).sort(),
        [...archived.map(table=>'public.harmonious_'+table),'auth.users','auth.identities'].sort());
      if(m.name==='member_reports'){
        const people=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
        await db.query('insert into auth.users(id) values($1),($2),($3)',people);
        await db.query(`insert into public.harmonious_reports(reporter_id,author_id,admin_id,fingerprint,evidence)
          values($1,$2,$3,repeat('0',64),'{}')`,people);
        await assert.rejects(checkedSnapshotStats(sandbox,applied),/harmonious_reports is not empty/);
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
      if(index>=membership){
        // Even excluded tables must be present and protected. The sandbox
        // rolls back each simulated restore problem independently.
        const changed=statement=>({sql:sql=>sandbox.sql(statement+';'+sql)});
        const protectedNames=['community_invitations','community_transfers','community_audit'];
        if(index>=workspace)protectedNames.push('community_records');
        if(index>=questionnaire)protectedNames.push('community_questionnaires');
        if(index>=conversations)protectedNames.push('community_events','community_mutes');
        for(const name of protectedNames){
          const table='public.harmonious_'+name;
          for(const statement of [`alter table ${table} disable row level security`,
            `grant select(community_id) on ${table} to authenticated`]){
            await assert.rejects(checkedSnapshotStats(changed(statement),applied),/Application protections not restored/);
          }
        }
        const invitation=`insert into harmonious_community_invitations(community_id,issuer_id,recipient_hash,code_hash)
          select community_id,id,repeat('a',64),repeat('b',64) from harmonious_community_memberships limit 1`;
        await assert.rejects(checkedSnapshotStats(changed(invitation),applied),/community_invitations is not empty/);
        const transfer=`with guest as (insert into auth.users(id) values(gen_random_uuid()) returning id),
            successor as (insert into harmonious_community_memberships(community_id,account_id)
              select m.community_id,g.id from harmonious_community_memberships m,guest g limit 1 returning community_id,id)
          insert into harmonious_community_transfers(community_id,from_id,to_id)
            select s.community_id,m.id,s.id from successor s join harmonious_community_memberships m using(community_id)`;
        await assert.rejects(checkedSnapshotStats(changed(transfer),applied),/community_transfers is not empty/);
        if(index>=workspace){
          // Restoring with triggers suppressed still has to validate the two
          // columns together. The same account owns a different membership
          // in each group, so checking just the account would miss this.
          const id='map-'+crypto.randomUUID();
          const record=`insert into harmonious_community_records(community_id,membership_id,kind,id,revision,content)
            select m.community_id,m.id,'map','${id}',1,jsonb_build_object(
              'id','${id}','name','Private','ownerId',m.id,'person','Reader','revision',1,
              'mapType','personal','visibility','private','nodes','[]'::jsonb,'relations','[]'::jsonb)
            from harmonious_community_memberships m join harmonious_communities c on m.community_id=c.id
            where c.name='Oak'`;
          const populated=await checkedSnapshotStats(changed(record),applied);
          assert.equal(populated.tables['public.harmonious_community_records'].rows,1);
          const crossed=changed(`${record}; set local session_replication_role=replica;
            update harmonious_community_records set community_id=(select id from harmonious_communities where name='River');
            set local session_replication_role=origin`);
          await assert.rejects(checkedSnapshotStats(crossed,applied),/Orphaned reference/);
        }
        if(index===questionnaire){
          const record=`select harmonious_community_questionnaire(m.account_id,m.community_id,m.id,m.permission_revision,
            'us-pilot-v1',true,0) from harmonious_community_memberships m
            join harmonious_communities c on m.community_id=c.id where c.name='Oak' and m.role='owner'`;
          const populated=await checkedSnapshotStats(changed(record),applied);
          assert.equal(populated.tables['public.harmonious_community_questionnaires'].rows,1);
          const orphan=changed(`${record}; set local session_replication_role=replica;
            update harmonious_community_questionnaires set community_id=gen_random_uuid();
            set local session_replication_role=origin`);
          await assert.rejects(checkedSnapshotStats(orphan,applied),/Orphaned reference/);
        }
        if(index===conversations){
          const counter='public.harmonious_community_events_id_seq';
          for(const statement of [`grant usage on sequence ${counter} to authenticated`,
            `grant update on sequence ${counter} to service_role`,`revoke select on sequence ${counter} from service_role`]){
            await assert.rejects(checkedSnapshotStats(changed(statement),applied),/Application protections not restored/);
          }
          // A restored mute or event must point to a membership in its own
          // space. Assign the same account's other membership in River.
          const wrongMember="(select m.id from harmonious_community_memberships m join harmonious_communities c on c.id=m.community_id where c.name='River')";
          // Explicit fixture ID zero avoids moving a sequence across rollbacks.
          const member=`with person as (insert into auth.users(id) values(gen_random_uuid()) returning id),
            peer as (insert into harmonious_community_memberships(community_id,account_id)
              select c.id,p.id from harmonious_communities c,person p where c.name='Oak' returning community_id,id)
            insert into harmonious_community_events(id,community_id,author_id,recipient_id,comparison_id,record_id,revision,event_type,event_no)
              overriding system value select 0,o.community_id,p.id,o.id,'thread','discussion',1,'inquiry',1 from peer p
              join harmonious_community_memberships o using(community_id) where o.role='owner';
            insert into harmonious_community_mutes select community_id,recipient_id,comparison_id from harmonious_community_events`;
          const populated=await checkedSnapshotStats(changed(member),applied);
          for(const name of ['community_events','community_mutes']){
            const table='public.harmonious_'+name;
            assert.equal(populated.tables[table].rows,1);
            for(const column of name==='community_events'?['recipient_id','author_id']:['recipient_id']){
              const crossed=changed(`${member}; set local session_replication_role=replica;
                update ${table} set ${column}=${wrongMember}; set local session_replication_role=origin`);
              await assert.rejects(checkedSnapshotStats(crossed,applied),/Orphaned reference/);
            }
          }
        }
        if(index===safety){
          // A restored Worker can request deletion through the checked RPC
          // only. It cannot invoke erasure directly or change alert numbers.
          const cutoffs='public.harmonious_community_cutoffs';
          for(const statement of [
            `alter table ${cutoffs} disable row level security`,
            `grant select(account_a) on ${cutoffs} to authenticated`,
            `grant execute on function ${retained} to anon`,
            `revoke execute on function ${retained} from service_role`,
            `alter function ${retained} security invoker`,
            `alter function ${retained} set search_path to public`,
            'alter function harmonious_community_moderation(uuid,text,jsonb) security definer',
            'grant delete on harmonious_community_records to service_role',
            'grant update(last_deleted_event) on harmonious_community_memberships to service_role',
            'drop trigger harmonious_community_fresh_alert on harmonious_community_events',
            'alter table harmonious_blocks enable replica trigger harmonious_community_contact_change',
            ...privateHelpers.map(fn=>`grant execute on function ${fn} to service_role`)
          ]){
            await assert.rejects(checkedSnapshotStats(changed(statement),applied),/Application protections not restored/);
          }
          const pair=[crypto.randomUUID(),crypto.randomUUID()].sort();
          const record=`insert into auth.users(id) values('${pair[0]}'),('${pair[1]}');
            insert into ${cutoffs}(account_a,account_b,ended_at) values('${pair[0]}','${pair[1]}',now())`;
          await assert.rejects(checkedSnapshotStats(changed(record),applied),/community_cutoffs is not empty/);
          // The upgrade rehearsal also compares the original beta tables
          // after the grant changes, using the new permissions.
          assert.deepEqual((await checkedSnapshotStats(sandbox,applied,schema.slice(0,start+1))).tables['auth.users'],
            snapshot.tables['auth.users']);
        }
        assert.deepEqual(await checkedSnapshotStats(sandbox,applied),snapshot);
      }
    }
  }
  for(const name of ['snapshot','commit','activity','facilitate','account_snapshot','activity_snapshot',
    'facilitation_snapshot','profile_names','commit_independent','block','block_state','report','can_review','purge_reports',
    'community_maps','community_commit','community_membership','community_workspace','community_save','community_save_private','community_questionnaire',
    'community_activity','community_notify','community_block_alerts','community_contacts','community_contact_change',
    'community_moderation','community_retained','community_erase_work','community_fresh_alert',
    'questionnaire_known','questionnaire_offered']){
    assert(functions.has('harmonious_'+name),name);
  }
}finally{await db.close();}
