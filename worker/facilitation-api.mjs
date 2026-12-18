import {requireInquirySupport} from './inquiry-compatibility.mjs';
import {stableJSON} from '../dist/account-model.mjs';
import {allowsBlockChanges} from './block-policy.mjs';
import {AccountError,checkBlockChanges,checkLegacyCapacity,projectAccountWorkspace,validateAccountChanges,initialAccountChanges,orderAccountChanges} from './account-policy.mjs';
import {TestAccounts,isTestUser,canManageTestAccounts} from './test-accounts.mjs';
import {validateFacilitatedBatch,facilitationChanges} from '../dist/facilitation.mjs';
import {comparisonPairKey,startComparisonThread} from '../dist/workspace.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function questionnaireAccess(snapshot,changes){
 // The scoped read checks the previous version and referenced threads too,
 // including sources whose private content is omitted from this snapshot.
 if(snapshot.protectedDraft)return false;
 const maps=snapshot.records.filter(r=>r.kind==='map'&&r.value.questionnaire);
 const protectedMaps=new Set(maps.map(r=>r.id)),privateMaps=new Set([...(snapshot.hiddenQuestionnaireIds||[]),...maps.filter(r=>r.value.visibility!=='shared'||r.value.deletedAt).map(r=>r.id)]);
 const privateThreads=new Set(snapshot.records.filter(r=>r.kind==='comparison_thread'&&[r.value.aMapId,r.value.bMapId].some(id=>privateMaps.has(id))).map(r=>r.id));
 const referencesPrivate=value=>value&&typeof value==='object'&&Object.entries(value).some(([key,child])=>(['mapId','aMapId','bMapId','originMapId','sourceMapId','targetMapId'].includes(key)&&privateMaps.has(child))||(key==='comparisonId'&&privateThreads.has(child))||referencesPrivate(child));
 return changes.every(change=>{
   if(change.kind==='map'&&(change.value?.questionnaire||protectedMaps.has(change.id)))return false;
   if(referencesPrivate(change.value))return false;
   const previous=snapshot.records.find(r=>r.kind===change.kind&&r.id===change.id);
   return !referencesPrivate(previous?.value);
 });
}
// The scoped command snapshot covers both the operator and the represented
// participant. An existing grant cannot override a block by either account.
function requireAvailablePair(snapshot,participantId,operatorId){
 if(snapshot.blockedIds?.includes(participantId)||snapshot.blockedIds?.includes(operatorId))
  throw new AccountError('Facilitation is unavailable for this account.',403);
}
export class FacilitationAPI{
 constructor(store,auth,env,actor,{inquiryCapable=true,largeLibraryCapable=true,largeRosterCapable=true,scopedRecordsCapable=true}={}){Object.assign(this,{store,auth,env,actor});this.inquiryCapable=inquiryCapable;this.capacity={largeLibraryCapable,largeRosterCapable,scopedRecordsCapable};}
 snapshot(command,input={}){
  if(!this.store.facilitationSnapshot)return this.store.snapshot();
  const {participantId,grantVersion,operationId,draftId}=input;
  const changes=command==='record'||command==='draft'?input.changes:undefined;
  // Only an older client needs a projected library before a first-time grant.
  const checkCapacity=command==='grant'&&!!operationId&&(!this.capacity.largeLibraryCapable||!this.capacity.largeRosterCapable||!this.capacity.scopedRecordsCapable);
  return this.store.facilitationSnapshot(this.actor.id,canManageTestAccounts(this.env,this.actor),command,
    {participantId,grantVersion,operationId,draftId,changes,checkCapacity});
 }
 async checkTarget(id){if(!UUID.test(id||''))throw new AccountError('Choose a test participant.');const user=await new TestAccounts(this.auth).call(`users/${id}`);if(!isTestUser(user))throw new AccountError('Facilitation is available only for test accounts.',403);return user;}
 grant(snapshot,id,version){requireAvailablePair(snapshot,id,this.actor.id);const g=(snapshot.facilitationGrants||[]).find(g=>g.participantId===id);if(!canManageTestAccounts(this.env,this.actor)||!g?.active||g.operatorId!==this.actor.id||g.version!==version)throw new AccountError('Facilitation permission ended or changed. Return to your own account.',403);return g;}
 async workspace(id,version){await this.checkTarget(id);const snapshot=await this.snapshot('workspace',{participantId:id,grantVersion:version});this.grant(snapshot,id,version);return this.view(snapshot,id);}
 view(snapshot,id){const result=projectAccountWorkspace(snapshot,id,{facilitated:true}),person=result.workspace.participants.find(p=>p.id===id);if(!person)throw new AccountError('The participant needs an initialized workspace.',409);return {...result,actor:person,operator:{id:this.actor.id,name:this.actor.name}};}
 async list(){
  const s=await this.snapshot('list'),manager=canManageTestAccounts(this.env,this.actor),blocked=new Set(s.blockedIds);
  const ownOrManaged=g=>g.participantId===this.actor.id||manager&&g.operatorId===this.actor.id;
  const available=g=>!blocked.has(g.participantId)&&!blocked.has(g.operatorId);
  const grants=(s.facilitationGrants||[]).filter(g=>ownOrManaged(g)&&available(g)),allowed=new Set();
  if(manager)for(const g of grants.filter(g=>g.active)){
   try{await this.checkTarget(g.participantId);allowed.add(g.participantId);}catch(e){if(e.status!==403)throw e;}
  }
  const participants=s.records.filter(r=>r.kind==='profile').map(r=>({id:r.id,name:r.value.name}))
   .filter(p=>p.id===this.actor.id||grants.some(g=>[g.operatorId,g.participantId].includes(p.id)));
  // The list RPC already excludes drafts that involve third parties blocked
  // by either person. Recheck available dependencies before rendering diffs.
  const drafts=(s.facilitationDrafts||[]).filter(d=>ownOrManaged(d)&&available(d)&&
   (d.participantId===this.actor.id||allowed.has(d.participantId))&&
   questionnaireAccess(s,d.changes)&&allowsBlockChanges(s,d.participantId,d.changes))
   .map(d=>({...d,review:facilitationChanges(s,d.changes)}));
  if(!this.inquiryCapable)for(const draft of drafts)requireInquirySupport(false,[],draft.changes);
  return {grants,participants,drafts};
 }
 async command(command,input){
  if(!['grant','revoke','draft','record','approve','decline','withdraw','comparison'].includes(command))throw new AccountError('Unknown facilitator action.');
  const id=input?.participantId;if(!UUID.test(id||'')||typeof input.operationId!=='string'||input.operationId.length<10||input.operationId.length>100)throw new AccountError('Invalid facilitation request.');
  const manager=canManageTestAccounts(this.env,this.actor);
  if(command==='grant'&&!manager)throw new AccountError('Only the organizer can enable facilitation.',403);
  const targetUser=manager?await this.checkTarget(id):null;if(!manager) if(this.actor.id!==id||!['revoke','approve','decline'].includes(command))throw new AccountError('This action belongs to the participant or organizer.',403);
  if(!manager&&command!=='revoke')await this.checkTarget(id);
  for(let attempt=0;attempt<4;attempt++){
   const snapshot=await this.snapshot(command,input),g=(snapshot.facilitationGrants||[]).find(g=>g.participantId===id);
   if(command!=='revoke')requireAvailablePair(snapshot,id,manager?this.actor.id:g?.operatorId);
   if(!['grant','revoke'].includes(command)){if(manager)this.grant(snapshot,id,input.grantVersion);else if(!g?.active||g.version!==input.grantVersion)throw new AccountError('Facilitation permission ended or changed.',403);}
   let clean={participantId:id,operationId:input.operationId,grantVersion:input.grantVersion,expectedVersion:input.expectedVersion,attested:input.attested===true,method:input.method};
   let starter;
   if(command==='grant'){
    if(!snapshot.records.some(r=>r.kind==='profile'&&r.id===id)){
     starter=initialAccountChanges({id,name:targetUser.user_metadata?.display_name||'Test participant'});
     if(!this.capacity.largeLibraryCapable||!this.capacity.largeRosterCapable||!this.capacity.scopedRecordsCapable){
      checkLegacyCapacity(projectAccountWorkspace(snapshot,id,{facilitated:true}).workspace,this.capacity,starter);
     }
    }
    clean.verifiedTest=true;
   }
   if(['approve','decline','withdraw'].includes(command)){
    const draft=(snapshot.facilitationDrafts||[]).find(d=>d.id===input.draftId&&d.participantId===id);
    if(!draft||draft.version!==input.draftVersion||draft.grantVersion!==g?.version)throw new AccountError('This draft changed or is unavailable.',409);
    Object.assign(clean,{draftId:draft.id,draftVersion:draft.version});if(command==='approve'){clean.changes=draft.changes;clean.method=manager?'verbal':'direct';}
   }else if(['draft','record'].includes(command))clean.changes=input.changes;
   if(command==='comparison'){
    const view=projectAccountWorkspace(snapshot,id,{facilitated:true}),sources=[input.aMapId,input.bMapId].map(mid=>view.workspace.maps.find(m=>m.id===mid&&!m.unavailable));
    if(!sources.every(Boolean)||sources[0].id===sources[1].id||!sources.some(m=>m.ownerId===id))throw new AccountError('Choose your participant’s map and another visible map.',403);
    const existing=snapshot.records.find(r=>r.kind==='comparison_thread'&&comparisonPairKey(r.value)===comparisonPairKey(input));if(existing)return {comparisonThread:existing.value,revision:existing.revision};
    const thread=startComparisonThread(view.workspace,input.aMapId,input.bMapId,id);clean.changes=[{kind:'comparison_thread',id:thread.id,expectedRevision:0,value:thread}];
   }
   if(clean.changes){if(!Array.isArray(clean.changes)||!questionnaireAccess(snapshot,clean.changes))throw new AccountError('Questionnaire answers and sharing are managed by the map owner.',403);clean.changes=orderAccountChanges(clean.changes);}
   // A retry can bypass ordinary edit validation. A saved operation ID
   // must not reveal an otherwise inaccessible contribution.
   if(clean.changes)checkBlockChanges(snapshot,id,clean.changes);
   requireInquirySupport(this.inquiryCapable,[],clean.changes);
   const prior=(snapshot.facilitationOperations||[]).find(p=>p.id===input.operationId);
   if(prior){if(prior.operatorId!==this.actor.id||stableJSON(prior.request)!==stableJSON(JSON.parse(JSON.stringify({command,input:clean}))))throw new AccountError('This operation already contains different content.',409);return this.store.facilitate(this.actor.id,this.env.TEST_ACCOUNT_ADMIN_ID||null,snapshot.revision,command,clean);}
   if(clean.changes){try{validateFacilitatedBatch(snapshot,id,clean.changes,{draft:command==='draft'});}catch(e){throw new AccountError(e.message);}clean.changes=validateAccountChanges(snapshot,id,clean.changes,{facilitated:true,...this.capacity});}
   try{const result=await this.store.facilitate(this.actor.id,this.env.TEST_ACCOUNT_ADMIN_ID||null,snapshot.revision,command,clean);if(starter){const fresh=await this.snapshot('grant',{participantId:id});if(!fresh.records.some(r=>r.kind==='profile'&&r.id===id))await this.store.commit(id,fresh.revision,starter);}return command==='comparison'?{comparisonThread:clean.changes[0].value,revision:1}:result;}catch(e){if(e.snapshotChanged)continue;throw e;}
  }
  throw new AccountError('Changes arrived while saving. Please review again.',409);
 }
}
