import {AccountError} from '../worker/account-policy.mjs';
import {readAccountSnapshot} from '../worker/supabase-store.mjs';

// The recovery sandbox runs a fresh psql session per call. Only the fixed
// expressions below enter the function body. Pass all values as one hex-encoded
// JSON argument so neither psql nor the SQL parser interprets fixture text.
export function recoveryStore(db,{legacy=false}={}){
  async function call(expression,...args){
    const hex=Buffer.from(JSON.stringify(args)).toString('hex');
    let result;
    try{
      result=JSON.parse(await db.sql(`
        set role service_role;
        create or replace function pg_temp.rehearse(params jsonb) returns jsonb
        language plpgsql security invoker set search_path='' as $rpc$
        begin
          return jsonb_build_object('data',public.${expression});
        exception when sqlstate 'PT400' or sqlstate 'PT403' or sqlstate 'PT409' then
          return jsonb_build_object('status',substr(sqlstate,3)::int,'retry',sqlerrm='snapshot_changed');
        end;
        $rpc$;
        select pg_temp.rehearse(convert_from(decode('${hex}','hex'),'UTF8')::jsonb);
      `));
    }catch{throw new Error('Recovery database call failed.');}
    if(result.status){
      const error=new AccountError('Recovery database rejected the operation.',result.status);
      error.snapshotChanged=result.retry;
      throw error;
    }
    return result.data;
  }

  const store={
    snapshot:()=>call('harmonious_snapshot()'),
    commit(actor,generation,changes,independent=false){
      const name=independent&&!legacy?'harmonious_commit_independent':'harmonious_commit';
      return call(name+'((params->>0)::uuid,(params->>1)::bigint,params->2)',actor,generation,changes);
    },
    activity:(actor,command,input={})=>call(
      'harmonious_activity((params->>0)::uuid,params->>1,params->2)',actor,command,input),
    facilitate:(actor,manager,generation,command,input)=>call(
      'harmonious_facilitate((params->>0)::uuid,(params->>1)::uuid,(params->>2)::bigint,params->>3,params->4)',
      actor,manager,generation,command,input)
  };
  // Exercise the Worker's existing fallbacks against the Worker 73 schema.
  if(legacy)return store;
  return {...store,
    block:(actor,target,blocked)=>call(
      'harmonious_block((params->>0)::uuid,(params->>1)::uuid,(params->>2)::boolean)',actor,target,blocked),
    report:(actor,command,input={})=>call(
      'harmonious_report((params->>0)::uuid,params->>1,params->2)',actor,command,input),
    accountSnapshot:(actor,changes=[])=>readAccountSnapshot(
      ({p_actor,p_changes,p_after,p_limit})=>call(
        'harmonious_account_snapshot((params->>0)::uuid,params->1,(params->>2)::jsonb,(params->>3)::int)',
        p_actor,p_changes,p_after,p_limit),actor,changes),
    activitySnapshot:(actor,open=false)=>call(
      'harmonious_activity_snapshot((params->>0)::uuid,(params->>1)::boolean)',actor,open),
    facilitationSnapshot:(actor,manager,command='list',input={})=>call(
      'harmonious_facilitation_snapshot((params->>0)::uuid,(params->>1)::boolean,params->>2,params->3)',
      actor,manager,command,input),
    profileNames:ids=>call('harmonious_profile_names(array(select jsonb_array_elements_text(params->0)))',ids)
  };
}
