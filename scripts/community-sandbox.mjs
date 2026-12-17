// Reusable lock barrier for the two optional, disposable PostgreSQL rehearsals.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {migrations,prepareDatabase} from './backup-database.mjs';

export async function prepareCommunitySandbox(db){
  const schema=await migrations();
  assert(schema.some(m=>m.name==='community_maps'));
  await db.sql(`create schema auth;
    create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);
    create table auth.identities(id uuid primary key,user_id uuid references auth.users);`);
  await prepareDatabase(db,schema);
  await db.sql(`create function public.test_commit(uuid,uuid,uuid,bigint,jsonb) returns text
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_commit($1,$2,$3,$4,$5)::text;
      exception when sqlstate 'PT404' or sqlstate 'PT409' then return sqlstate;
      end $$;`);
  const version=await db.sql('show server_version;');
  assert.match(version,/^17\./);
  async function race(label,block,attempts){
    const locker=db.spawn(['psql','-XqAt','-v','ON_ERROR_STOP=1']);
    const done=once(locker,'close');
    locker.stderr.resume();
    try{
      locker.stdin.write(`begin; set local idle_in_transaction_session_timeout='25s'; ${block};\n\\echo READY\n`);
      const [out]=await once(locker.stdout,'data',{signal:AbortSignal.timeout(5000)});
      assert.match(out.toString(),/READY/);
      const pending=Promise.allSettled(attempts.map(sql=>db.sql(`set application_name='${label}';
        set statement_timeout='18s'; set lock_timeout='15s'; ${sql}`)));
      // Prove all sessions are in flight, waiting on real PostgreSQL locks.
      for(let i=0;;i++){
        const n=await db.sql(`select count(*) from pg_stat_activity
          where application_name='${label}' and wait_event_type='Lock' and state='active';`);
        if(Number(n)===attempts.length)break;
        if(i>65)assert.fail(label+' lock barrier failed: '+n);
        await wait(40);
      }
      locker.stdin.end('commit;\n');
      assert.equal((await done)[0],0);
      const records=await pending;
      for(const r of records)assert.equal(r.status,'fulfilled',label+' SQL failed');
      return records.map(r=>r.value);
    }finally{
      if(!locker.stdin.writableEnded)locker.stdin.end('rollback;\n');
    }
  }
  return {schema,version,race};
}
