import {AccountError} from './account-policy.mjs';
// Both save paths follow the same compile-time switch. No client or
// deployment binding can request the relaxed check or override the RPC.
function independentCommit(){return import.meta.harmoniousIndependentRPC||'harmonious_commit_independent';}
// A page is internally consistent. If a commit lands between pages restart
// from the beginning, never combining records from different generations.
export async function readAccountSnapshot(readPage,actorId,changes=[],limit=1000){
  const incomplete=()=>new AccountError('Could not load the complete workspace.',503);
  for(let attempt=0;attempt<4;attempt++){
    const cursors=new Set();
    let result,after=null;
    for(;;){
      // Edits are only used for first-page conflict and reference metadata.
      const {next,...page}=await readPage({p_actor:actorId,p_changes:after?[]:changes,p_after:after,p_limit:limit})??{};
      if(!Array.isArray(page.records)||page.records.length>limit||!Number.isSafeInteger(page.revision))throw incomplete();
      if(!result)result=page;
      else if(page.revision!==result.revision)break;
      else result.records.push(...page.records);
      // The final page has an explicit null cursor. A missing cursor must
      // never turn a partial library into the basis for a save or export.
      if(next===null)return result;
      const last=page.records.at(-1);
      if(!last||typeof next?.kind!=='string'||typeof next.id!=='string'||next.kind!==last.kind||next.id!==last.id)throw incomplete();
      const key=JSON.stringify([next.kind,next.id]);
      if(cursors.has(key))throw incomplete();
      cursors.add(key);
      after=next;
    }
  }
  throw new AccountError('The workspace changed during loading. Please try again.',409);
}

export class SupabaseStore{
  constructor(env,fetcher=(...args)=>fetch(...args)){this.env=env;this.fetcher=fetcher;}
  async rpc(name,input={}){
    const response=await this.fetcher(`${this.env.SUPABASE_URL}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:this.env.SUPABASE_SECRET_KEY,'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
    const result=await response.json();
    if(!response.ok){
      if(['harmonious_community_workspace','harmonious_community_save','harmonious_community_save_private','harmonious_community_questionnaire','harmonious_community_activity',
        'harmonious_community_retained','harmonious_community_contacts','harmonious_community_moderation'].includes(name)){
        const status=Number(result?.code?.match?.(/^PT(400|403|404|409)$/)?.[1]);
        if(!status||status!==response.status)throw new AccountError('Community maps are temporarily unavailable.',503);
        const error=new AccountError(status===404?'This community is unavailable.':
          status===409?'The community changed. Please check your saved work before trying again.':
          status===403?'This change is unavailable in your community.':'Check your community map request.',status);
        error.snapshotChanged=status===409&&result.message==='snapshot_changed';
        throw error;
      }
      if(name==='harmonious_community_membership')
        throw new AccountError('Community access is temporarily unavailable.',503);
      if(name==='harmonious_community_maps'||name==='harmonious_community_commit'){
        if(response.status===404&&result?.code==='PT404')throw new AccountError('This community item is unavailable.',404);
        if(response.status===409)throw new AccountError('This map changed. Reopen it before saving.',409);
        if(response.status===400)throw new AccountError('Check the community map request.',400);
        throw new AccountError('Community maps are temporarily unavailable.',503);
      }
      const denied=['harmonious_block','harmonious_report'].includes(name)
        ?'This safety action is unavailable. Refresh your maps and try again.'
        :'Facilitation permission ended or changed.';
      const error=new AccountError(response.status===403?denied:response.status===409?'Changes arrived while saving. Please refresh and review again.':'Saved data is temporarily unavailable.',[400,403,409].includes(response.status)?response.status:503);
      error.snapshotChanged=result.message==='snapshot_changed';throw error;
    }
    return result;
  }
  communitySafety(actorId,area,command,input={}){
    if(!['retained','contacts','moderation'].includes(area))throw new AccountError('Unknown community action.',400);
    return this.rpc('harmonious_community_'+area,{p_actor:actorId,p_command:command,p_input:input});
  }
  communityMembership(actorId,command,input){
    return this.rpc('harmonious_community_membership',{p_actor:actorId,p_command:command,p_input:input});
  }
  setCommunityQuestionnaire(actorId,{communityId,membershipId,permissionRevision},{version,enabled,expectedRevision}){
    return this.rpc('harmonious_community_questionnaire',{p_actor:actorId,p_community:communityId,
      p_membership:membershipId,p_permission_revision:permissionRevision,p_version:version,
      p_enabled:enabled,p_expected_revision:expectedRevision});
  }
  communityActivity(actorId,{communityId,membershipId,permissionRevision},command,input={}){
    return this.rpc('harmonious_community_activity',{p_actor:actorId,p_community:communityId,
      p_membership:membershipId,p_permission_revision:permissionRevision,p_command:command,p_input:input});
  }
  communitySnapshot(actorId,{communityId,membershipId,permissionRevision},changes=[],limit=1000){
    return readAccountSnapshot(page=>this.rpc('harmonious_community_workspace',{
      ...page,p_community:communityId,p_membership:membershipId,p_permission_revision:permissionRevision
    }),actorId,changes,limit);
  }
  saveCommunityWorkspace(actorId,{communityId,membershipId,permissionRevision},revision,changes,witness){
    const params={p_actor:actorId,p_community:communityId,p_membership:membershipId,
      p_permission_revision:permissionRevision,p_revision:revision,p_changes:changes};
    if(independentCommit()!=='harmonious_commit'&&typeof witness==='string'&&/^[0-9a-f]{64}$/.test(witness))
      return this.rpc('harmonious_community_save_private',{...params,p_witness:witness});
    return this.rpc('harmonious_community_save',params);
  }
  communityMaps(actorId,communityId,cursor){
    return this.rpc('harmonious_community_maps',{p_actor:actorId,p_community:communityId,p_after:cursor?.after??null,
      p_membership:cursor?.membershipId??null,p_permission_revision:cursor?.permissionRevision??null});
  }
  commitCommunityMaps(actorId,communityId,{membershipId,permissionRevision,changes}){
    return this.rpc('harmonious_community_commit',{p_actor:actorId,p_community:communityId,p_membership:membershipId,
      p_permission_revision:permissionRevision,p_changes:changes});
  }
  block(actorId,targetId,blocked){
    return this.rpc('harmonious_block',{p_actor:actorId,p_target:targetId,p_blocked:blocked});
  }
  report(actorId,command,input={}){
    return this.rpc('harmonious_report',{p_actor:actorId,p_command:command,p_input:input});
  }
  facilitate(operator,manager,generation,command,input){return this.rpc('harmonious_facilitate',{p_operator:operator,p_manager:manager,p_generation:generation,p_command:command,p_input:input});}
  accountSnapshot(actorId,changes=[]){
    return readAccountSnapshot(input=>this.rpc('harmonious_account_snapshot',input),actorId,changes);
  }
  activitySnapshot(actorId,open=false){
    return this.rpc('harmonious_activity_snapshot',{p_actor:actorId,p_open:open});
  }
  facilitationSnapshot(actorId,manager,command='list',input={}){
    return this.rpc('harmonious_facilitation_snapshot',{p_actor:actorId,p_manager:manager,p_command:command,p_input:input});
  }
  profileNames(ids){return this.rpc('harmonious_profile_names',{p_ids:ids});}
  activity(actorId,command,input={}){return this.rpc('harmonious_activity',{p_actor:actorId,p_command:command,p_input:input});}
  commit(actorId,generation,changes,independent=false){
    // The strict fallback substitutes the generation-checked RPC at build time.
    return this.rpc(independent?independentCommit():'harmonious_commit',
      {p_actor:actorId,p_generation:generation,p_changes:changes});
  }
}
