import {INQUIRY_CAPABILITY} from '../dist/account-model.mjs';
import {requireInquirySupport} from './inquiry-compatibility.mjs';
import {AccountError} from './account-policy.mjs';
import {handleActivity} from './activity-api.mjs';
import {activityEventForChange} from './activity-events.mjs';
import {accountBody} from './account-auth.mjs';
import {fields,revision,text,uuid} from './community-api.mjs';
import {communityScope,projectCommunityWorkspace,validateCommunityChanges} from './community-policy.mjs';
import {comparisonPairKey,startComparisonThread} from '../dist/workspace.mjs';
import {QUESTIONNAIRE_CATALOG_CAPABILITY,PILOT_VERSION} from '../dist/questionnaire-catalog.mjs';

const invalid=()=>new AccountError('Check the community conversation request.',400);
const missing=()=>new AccountError('This conversation is unavailable.',404);
const conflict=()=>new AccountError('The maps changed. Review this conversation before trying again.',409);
export function requireConversations(declared){
  if(!declared.includes('community-conversations-v1')||!declared.includes('community-questionnaire-v1'))
    throw new AccountError('Refresh Harmonious to use community conversations.',409);
}

async function startPair(store,actorId,scope,input,declared){
  const {membershipId}=scope;
  if(!fields(input,'aMapId','bMapId')||!text(input.aMapId,200)||!text(input.bMapId,200))throw invalid();
  for(let attempt=0;attempt<4;attempt++){
    const snapshot=await store.communitySnapshot(actorId,scope);
    if(snapshot.membershipId!==membershipId||snapshot.communityId!==scope.communityId||
      snapshot.permissionRevision!==scope.permissionRevision)throw missing();
    const {workspace}=projectCommunityWorkspace(snapshot,membershipId);
    requireInquirySupport(declared.includes(INQUIRY_CAPABILITY),workspace.discussions);
    const maps=[input.aMapId,input.bMapId].map(id=>workspace.maps.find(m=>m.id===id));
    if(maps.some(m=>!m||m.deletedAt||m.unavailable||m.questionnaire?.status==='draft')||
      maps[0].ownerId===maps[1].ownerId||!maps.some(m=>m.ownerId===membershipId))throw missing();
    if(!declared.includes(QUESTIONNAIRE_CATALOG_CAPABILITY)&&maps.some(m=>m.questionnaire&&m.questionnaire.version!==PILOT_VERSION))
      throw new AccountError('Refresh Harmonious to compare these maps.',409);
    const existing=workspace.comparisonThreads.find(t=>comparisonPairKey(t)===comparisonPairKey(input));
    if(existing)return {comparisonThread:existing,revision:1};
    const thread=startComparisonThread(workspace,input.aMapId,input.bMapId,membershipId);
    const changes=validateCommunityChanges(snapshot,membershipId,[
      {kind:'comparison_thread',id:thread.id,expectedRevision:0,value:thread}
    ],{startThread:true});
    try{
      await store.saveCommunityWorkspace(actorId,scope,snapshot.revision,changes);
      return {comparisonThread:thread,revision:1};
    }catch(error){if(!error.snapshotChanged)throw error;}
  }
  throw conflict();
}

// Bind the audience shown by the composer to the map revision the author
// reviewed. A retry after a concurrent share must not publish a private save.
export function prepareCommunityEvents(snapshot,memberId,accepted,review){
  const threads=new Map(snapshot.records.filter(r=>r.kind==='comparison_thread').map(r=>[r.id,r.value]));
  const maps=new Map(snapshot.records.filter(r=>r.kind==='map').map(r=>[r.id,r]));
  const old=new Map(snapshot.records.filter(r=>r.kind==='discussion').map(r=>[r.id,r]));
  const checked=new Set();
  for(const row of accepted){
    if(row.kind!=='discussion'||!row.value.comparisonId)continue;
    const thread=threads.get(row.value.comparisonId);
    if(!thread?.participants.includes(memberId))throw missing();
    const pair=[maps.get(thread.aMapId),maps.get(thread.bMapId)];
    const own=pair.find(r=>r?.ownerId===memberId);
    if(!own||!pair.every(r=>r&&(r===own||r.value.visibility==='shared')))throw missing();
    const seen=review?.[thread.id];
    if(!fields(seen,'revision','visibility')||seen.revision!==own.revision||seen.visibility!==own.value.visibility)
      throw conflict();
    checked.add(thread.id);
    if(own.value.visibility!=='shared')continue;
    const event=activityEventForChange(snapshot,old.get(row.id),{...row,ownerId:memberId,revision:row.expectedRevision+1});
    if(event)row.event={eventType:event.eventType,recipientId:event.recipientId};
    else if(row.value.kind==='reply'&&!old.has(row.id)&&row.value.status==='active')
      row.event={eventType:'counterpart_decision',recipientId:thread.participants.find(id=>id!==memberId)};
  }
  if(review!==undefined&&!fields(review,...checked))throw invalid();
}

// Reuse Activity's normal filtering, mute, read and navigation rules. This
// adapter has no personal-workspace methods. Bind the recipient metadata and
// the authorized workspace to the same admission and consistent generation.
function activityStore(store,actorId,scope){
  const {membershipId}=scope;
  return {
    async activitySnapshot(_,open){
      for(let attempt=0;attempt<4;attempt++){
        const inbox=await store.communityActivity(actorId,scope,'snapshot');
        if(!revision(inbox?.revision)||!Array.isArray(inbox.events)||!Array.isArray(inbox.mutes))
          throw new AccountError('Community activity is temporarily unavailable.',503);
        // Most polls have no incoming activity. Avoid reading any map data.
        if(!open&&!inbox.events.length&&!inbox.mutes.length)
          return {...inbox,actorId:membershipId,records:[]};
        const snapshot=await store.communitySnapshot(actorId,scope);
        if(snapshot.membershipId!==membershipId||snapshot.communityId!==scope.communityId||
          snapshot.permissionRevision!==scope.permissionRevision)throw missing();
        if(inbox.revision!==snapshot.revision)continue;
        return {...communityScope(snapshot,membershipId),events:inbox.events,mutes:inbox.mutes,actorId:membershipId};
      }
      throw conflict();
    },
    activity:(_,command,input)=>store.communityActivity(actorId,scope,command,input)
  };
}

export async function handleCommunityConversations(request,actor,store,communityId,part,action,declared){
  requireConversations(declared);
  const list=part==='activity'&&!action;
  if(request.method!==(list?'GET':'POST'))throw new AccountError('Method not allowed.',405);
  const params=new URL(request.url).searchParams;
  const body=list?Object.fromEntries(params):await accountBody(request,16384);
  if(!body||typeof body!=='object'||Array.isArray(body)||params.size!==(list?Object.keys(body).length:0))throw invalid();
  if(list){
    if(!/^[1-9]\d*$/.test(body.permissionRevision))throw invalid();
    body.permissionRevision=Number(body.permissionRevision);
  }
  const {membershipId,permissionRevision,...input}=body;
  if(!uuid(membershipId)||!revision(permissionRevision))throw invalid();
  const scope={communityId,membershipId,permissionRevision};
  if(part==='comparisons')return startPair(store,actor.id,scope,input,declared);
  const keys={open:['id'],mute:['comparisonId','muted'],read:['ids','read',...('snapshotToken' in input?['snapshotToken']:[])]};
  if(list?Object.keys(input).some(k=>!['filter','cursor'].includes(k)):!fields(input,...keys[action]))throw invalid();
  const result=await handleActivity(activityStore(store,actor.id,scope),{id:membershipId},action||'list',input);
  requireInquirySupport(declared.includes(INQUIRY_CAPABILITY),result.workspaceEnvelope?.workspace.discussions);
  if(!declared.includes(QUESTIONNAIRE_CATALOG_CAPABILITY)&&result.workspaceEnvelope?.workspace.maps.some(
    m=>!m.deletedAt&&!m.unavailable&&m.questionnaire&&m.questionnaire.version!==PILOT_VERSION))
    throw new AccountError('Refresh Harmonious to open this activity.',409);
  return result;
}
