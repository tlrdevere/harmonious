import assert from 'node:assert/strict';
import {fixture,alice,bob,organizer,outsider} from './facilitation-fixture.mjs';
import {SupabaseStore} from '../worker/supabase-store.mjs';

// Only the HTTP transport to PostgREST is replaced. The production store
// sends its actual RPC names, parameters and JSON to a migrated database.
export async function communityFixture(){
  const f=await fixture(),{db,env}=f;
  const dual=organizer;
  const oak=crypto.randomUUID(),river=crypto.randomUUID();
  env.COMMUNITY_MAPS='enabled';
  await db.exec('reset role');
  try{
    await db.query("insert into harmonious_communities(id,name) values ($1,'Oak Street'),($2,'River Club')",[oak,river]);
    for(const [space,owner] of [[oak,alice],[river,bob]]){
      await db.query(`insert into harmonious_community_memberships(community_id,account_id,role)
        values ($1,$2,'owner'),($1,$3,'member')`,[space,owner.id,dual.id]);
    }
  }finally{await db.exec('set role service_role');}

  return {...f,beta:f.store,...communityTransport(db,env),oak,river,dual,alice,bob,outsider};
}

export function communityTransport(db,env){
  const calls=[],inputs=[];
  const store=new SupabaseStore(env,async(url,{headers,body,method})=>{
    assert.equal(method,'POST');
    assert.equal(headers.apikey,env.SUPABASE_SECRET_KEY);
    const rpc=new URL(url).pathname.split('/').at(-1);
    const args=JSON.parse(body);
    calls.push(rpc);
    inputs.push(args);
    const read=rpc==='harmonious_community_maps';
    const membership=['harmonious_community_membership','harmonious_community_retained',
      'harmonious_community_contacts','harmonious_community_moderation'].includes(rpc);
    const privateSave=rpc==='harmonious_community_save_private';
    const workspace=rpc==='harmonious_community_workspace',save=privateSave||rpc==='harmonious_community_save';
    const settings=rpc==='harmonious_community_questionnaire';
    const activity=rpc==='harmonious_community_activity';
    assert(activity||read||membership||workspace||save||settings||rpc==='harmonious_community_commit','Unexpected call to '+rpc);
    const keys=activity?['p_actor','p_community','p_membership','p_permission_revision','p_command','p_input']:
      membership?['p_actor','p_command','p_input']:
      settings?['p_actor','p_community','p_membership','p_permission_revision','p_version','p_enabled','p_expected_revision']:
      workspace||save?['p_actor','p_community','p_membership','p_permission_revision','p_changes',...(privateSave?['p_revision','p_witness']:save?['p_revision']:['p_after','p_limit'])]:
      ['p_actor','p_community',...(read?['p_after']:[]),'p_membership','p_permission_revision',...(read?[]:['p_changes'])];
    assert.deepEqual(Object.keys(args).sort(),[...keys].sort());
    const params=keys.map((key,i)=>key+'=> $'+(i+1)).join(',');
    try{
      const result=await db.query('select public.'+rpc+'('+params+') as data',
        keys.map(k=>k==='p_changes'||k==='p_input'||workspace&&k==='p_after'&&args[k]?JSON.stringify(args[k]):args[k]));
      return Response.json(result.rows[0].data);
    }catch(error){
      if(!/^PT(400|403|404|409)$/.test(error.code))throw error;
      return Response.json({code:error.code,message:error.message},{status:Number(error.code.slice(2))});
    }
  });
  return {store,calls,inputs};
}
