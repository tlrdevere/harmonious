// Exercise the old and new triggers on the same disposable database. Write
// directly as the service role to isolate the SQL guard from Worker validation.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {alice} from './accounts.test.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';

const migration='20261215010000_deleted_map_lookup.sql';
const db=new PGlite();
const apply=async file=>db.exec(await readFile('supabase/migrations/'+file,'utf8'));
const snapshot=async()=>(await db.query('select public.harmonious_snapshot() as data')).rows[0].data;
const insert=(kind,value)=>db.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
  values ($1,$2,$3,1,$4)`,[kind,value.id,alice.id,JSON.stringify(value)]);
const keys=['mapId','aMapId','bMapId','originMapId','sourceMapId','targetMapId'];
async function exercise(){
  const deleted=e=>e.code==='PT409'&&e.message==='A source map was deleted';
  for(const key of keys){
    for(const value of ['42',['active','42'],[['42']]]){
      const history=[{earlier:[{[key]:value}]}];
      await assert.rejects(insert('idea',{id:'blocked',history}),deleted);
    }
  }
  for(const parent of [{comparisonId:'thread'},{proposalId:'proposal'}]){
    await assert.rejects(insert('idea',{id:'child',...parent}),deleted);
  }
  await assert.rejects(insert('endorsement',{id:'co-sign',sourceMapId:'42',status:'active'}),deleted);
  await insert('endorsement',{id:crypto.randomUUID(),sourceMapId:'42',status:'withdrawn'});
  // Preserve lax JSONPath's two array unwraps without coercing JSON numbers,
  // free text or unrelated keys into references.
  await insert('idea',{id:crypto.randomUUID(),originMapId:'active',history:[
    {mapId:42},{mapId:[[['42']]]},{targetMapId:null},{aMapId:false},{otherMapId:'42'},{notes:'42'}
  ]});
}

try{
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)');
  await db.query('insert into auth.users values ($1)',[alice.id]);
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')&&f<migration).sort())await apply(file);
  await db.exec('set role service_role');
  const map=initialAccountChanges(alice)[1].value;
  for(const id of ['42','active'])await insert('map',{...map,id});
  const pair={aMapId:'42',bMapId:'active',participants:[alice.id],createdBy:alice.id,status:'active'};
  await insert('comparison_thread',{...pair,id:'thread'});
  await insert('comparison',{...pair,id:'proposal',comparisonId:'thread'});
  const value={...map,id:'42',deletedAt:new Date().toISOString()};
  await db.query('select public.harmonious_commit($1,$2,$3)',[alice.id,(await snapshot()).revision,
    JSON.stringify([{kind:'map',id:value.id,value,expectedRevision:1}])]);
  await exercise();
  const before=await snapshot();
  await db.exec('reset role');
  // Exercise the complete Phase 1C upgrade on populated tables, including
  // a pre-existing tombstone and its dependent comparison history.
  for(const file of [migration,'20261215020000_scoped_accounts.sql',
    '20261215030000_scoped_activity.sql','20261215040000_scoped_facilitation.sql'])await apply(file);
  await db.exec('set role service_role');
  assert.deepEqual(await snapshot(),before);
  await exercise();
  const refs=await db.query('select public.harmonious_map_refs($1) as id',[JSON.stringify(
    keys.map(key=>({[key]:key,history:[{mapId:key}]}))
  )]);
  assert.deepEqual(refs.rows.map(r=>r.id).sort(),keys.slice().sort());
  const privileges=await db.query(`select prosecdef,has_function_privilege('anon',oid,'execute') as anon,
    has_function_privilege('authenticated',oid,'execute') as authenticated
    from pg_proc where proname='harmonious_map_refs'`);
  assert.deepEqual(privileges.rows,[{prosecdef:false,anon:false,authenticated:false}]);

  // Count actual record visits inside the trigger, independent of CPU speed.
  await db.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
    select 'map','example-'||n,$1,1,$2::jsonb || jsonb_build_object('id','example-'||n)
    from generate_series(1,1000) n`,[alice.id,JSON.stringify(map)]);
  await db.exec('reset role; analyze public.harmonious_records; set role service_role');
  await db.transaction(async tx=>{
    const reads=async()=>(await tx.query(`select seq_tup_read+idx_tup_fetch as n
      from pg_stat_xact_user_tables where relname='harmonious_records'`)).rows[0].n;
    const baseline=await reads();
    await tx.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
      values ('idea','wording',$1,1,'{"id":"wording","originMapId":"active"}')`,[alice.id]);
    assert((await reads())-baseline<10,'One wording must not scan unrelated private libraries');
  });
}finally{
  await db.close();
}
console.log('Deleted map lookup passed for prior and migrated references, arrays, history, parents, withdrawal and permissions.');
