import {INQUIRY_CAPABILITY} from '../dist/account-model.mjs';
import {requireInquirySupport} from './inquiry-compatibility.mjs';
import {handleCommunityConversations,prepareCommunityEvents,requireConversations} from './community-conversations.mjs';
import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';
import {fields,revision,uuid,text} from './community-api.mjs';
import {membershipConfigured,membershipEnabled,testSpacesEnabled} from './community-membership.mjs';
import {isTestSpace} from './test-spaces.mjs';
import {communityScope,validateCommunityChanges,projectCommunityWorkspace} from './community-policy.mjs';
import {accountKey,mapFingerprint,stableJSON} from '../dist/account-model.mjs';
import {QUESTIONNAIRE_CATALOG_CAPABILITY,PILOT_VERSION,findQuestionnaire,questionnaireOffered} from '../dist/questionnaire-catalog.mjs';
import {validateQuestionnaireMap} from '../dist/questionnaire-model.mjs';

const unavailable=()=>new AccountError('This community is unavailable.',404);
const invalid=()=>new AccountError('Check the community workspace request.',400);
const conflict=()=>new AccountError('This item changed. Check the saved version in this community before trying again.',409);
const updateNeeded=()=>new AccountError('Refresh Harmonious to use this community questionnaire.',409);
const settingRevision=n=>Number.isSafeInteger(n)&&n>=0;
function checkedSetting(value,catalog){
  if(!fields(value,'version','enabled','revision')||!findQuestionnaire(value.version)||
    typeof value.enabled!=='boolean'||!settingRevision(value.revision))
    throw new AccountError('Could not check the community questionnaire. Please try again.',503);
  // Retiring a questionnaire also closes old community offers without
  // rewriting any settings. Pilot-only readers can still use their maps.
  return {...value,enabled:value.enabled&&questionnaireOffered(value.version)&&(catalog||value.version===PILOT_VERSION)};
}
const scopeKeys=['membershipId','permissionRevision'];
function scopeFromURL(params){
  const input=Object.fromEntries(params);
  if(params.size!==2||!fields(input,...scopeKeys)||!/^[1-9]\d*$/.test(input.permissionRevision))throw invalid();
  return {...input,permissionRevision:Number(input.permissionRevision)};
}
function validateBatch(changes){
  if(!Array.isArray(changes)||!changes.length||changes.length>500)throw invalid();
  const seen=new Set();
  for(const row of changes){
    if(!fields(row,'kind','id','value','expectedRevision')||
       !['map','idea','definition','discussion','endorsement'].includes(row.kind)||
       !text(row.id,200)||row.value?.id!==row.id||!Number.isSafeInteger(row.expectedRevision)||row.expectedRevision<0)
      throw invalid();
    const key=accountKey(row.kind,row.id);
    if(seen.has(key))throw invalid();
    seen.add(key);
  }
}
const invalidCopy=()=>new AccountError('This map is no longer available to copy.',403);
function philosophyWording(nodes){
  // Independent copies get new child IDs and no questionnaire metadata.
  return nodes.map(({id,questionnaireItem,questionnaireRating,...fields})=>fields);
}
async function checkCopy(snapshot,memberId,changes,owned,proof){
  const maps=changes.filter(c=>c.kind==='map');
  // Philosophy answers have no ordinary idea placement. A new independent
  // fourth frame must therefore prove its source even with zero other nodes.
  const detached=maps.filter(c=>c.value.philosophyNodes&&!c.value.questionnaire&&
    !owned.get(accountKey('map',c.id))?.value.philosophyNodes);
  if(!proof){
    if(detached.length)throw invalidCopy();
    return;
  }
  if(maps.length!==1||maps[0].expectedRevision!==0||maps[0].value.questionnaire)throw invalidCopy();
  const source=projectCommunityWorkspace(snapshot,memberId).workspace.maps.find(m=>m.id===proof.mapId);
  if(!source||source.unavailable||source.deletedAt||source.questionnaire?.status==='draft')throw invalidCopy();
  if(await mapFingerprint(source)!==proof.fingerprint)
    throw new AccountError('This map changed. Reopen it before making a copy.',409);
  const copy=maps[0].value;
  if(!Array.isArray(copy.philosophyNodes)&&!source.philosophyNodes)return;
  if(!Array.isArray(copy.philosophyNodes)||!source.philosophyNodes||
    copy.philosophyNodes.some(n=>!n||n.parent!==null&&source.philosophyNodes.some(s=>s.id===n.id))||
    stableJSON(philosophyWording(copy.philosophyNodes))!==stableJSON(philosophyWording(source.philosophyNodes)))
    throw invalidCopy();
}
function sharingChange(snapshot,memberId,{mapId,visibility,expectedRevision}){
  const map=snapshot.records.find(r=>r.kind==='map'&&r.id===mapId&&r.ownerId===memberId);
  if(!map||map.value.ownerId!==memberId)throw unavailable();
  if(map.value.questionnaire?.status==='draft')throw new AccountError('Finish the private questionnaire before sharing this map.',403);
  if(map.revision!==expectedRevision&&map.revision!==expectedRevision+1)throw conflict();
  if(map.revision===expectedRevision&&map.value.visibility===visibility)throw conflict();
  // Publishing is always a choice about the exact saved map being reviewed.
  // Never attach unsaved node changes to an audience change.
  return {kind:'map',id:mapId,expectedRevision,value:{...map.value,visibility}};
}

export async function handleCommunityWorkspace(request,env,actor,store,declared){
  const {pathname,searchParams}=new URL(request.url),[, , ,communityId,part,action]=pathname.split('/');
  const pilot=isTestSpace(communityId);
  if(pilot?(!testSpacesEnabled(env,actor)||!['workspace','sharing','comparisons','activity'].includes(part))
    :!membershipConfigured(env))throw unavailable();
  if(!pilot&&!membershipEnabled(env,actor)||request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('Use your own verified account to open a community.',403);
  if(!declared.includes('community-workspace-v1'))throw new AccountError('Refresh Harmonious to use community maps.',409);
  const reading=request.method==='GET',sharing=part==='sharing',settings=part==='questionnaire';
  const capable=declared.includes('community-questionnaire-v1'),catalog=declared.includes(QUESTIONNAIRE_CATALOG_CAPABILITY);
  if(!uuid(communityId))throw unavailable();
  if(part==='comparisons'||part==='activity')return handleCommunityConversations(request,actor,store,communityId,part,action,declared);
  if(sharing||settings?request.method!=='POST':!['GET','PUT'].includes(request.method))
    throw new AccountError('Method not allowed.',405);
  const body=reading?scopeFromURL(searchParams):await accountBody(request,sharing||settings?4096:2_000_000);
  const keys=settings?['enabled','version','expectedRevision']:sharing?['mapId','visibility','expectedRevision']:
    ['changes',...['questionnaireRevision','copySource','discussionAudience'].filter(k=>body?.[k]!==undefined)];
  if(!reading&&(searchParams.size||!fields(body,...scopeKeys,...keys)))throw invalid();
  const {membershipId,permissionRevision}=body;
  if(!uuid(membershipId)||!revision(permissionRevision))throw invalid();
  const scope={communityId,membershipId,permissionRevision};
  if(settings){
    if(!capable)throw updateNeeded();
    if(!findQuestionnaire(body.version)||typeof body.enabled!=='boolean'||!settingRevision(body.expectedRevision))throw invalid();
    if(!questionnaireOffered(body.version)&&body.enabled)throw conflict();
    if(!catalog){
      // A legacy toggle cannot select or overwrite a different offering.
      // The RPC rechecks the revision and the caller's role under lock.
      if(body.version!==PILOT_VERSION)throw updateNeeded();
      const snapshot=await store.communitySnapshot(actor.id,scope);
      const current=checkedSetting(snapshot.questionnaireSetting,false);
      if(current.version!==PILOT_VERSION)throw updateNeeded();
      if(body.expectedRevision>current.revision)throw conflict();
    }
    const result=await store.setCommunityQuestionnaire(actor.id,scope,body);
    return {questionnaireSetting:checkedSetting(result,catalog)};
  }
  if(body.questionnaireRevision!==undefined&&!settingRevision(body.questionnaireRevision))throw invalid();
  if(body.copySource!==undefined){
    const proof=body.copySource;
    if(!fields(proof,'mapId','fingerprint')||!text(proof.mapId,200)||
      typeof proof.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(proof.fingerprint))throw invalid();
  }
  if(sharing){
    if(!text(body.mapId,200)||!revision(body.expectedRevision)||!['shared','private'].includes(body.visibility))throw invalid();
  }else if(!reading)validateBatch(body.changes);

  for(let attempt=0;attempt<4;attempt++){
    const snapshot=await store.communitySnapshot(actor.id,scope,body.changes||[]);
    if(snapshot.communityId!==communityId||snapshot.membershipId!==membershipId||
      snapshot.permissionRevision!==permissionRevision)throw unavailable();
    const person=snapshot.records.find(r=>r.kind==='profile'&&r.id===membershipId)?.value;
    if(!text(person?.name,100))throw unavailable();
    if(snapshot.records.some(r=>r.kind==='comparison_thread')||body.discussionAudience!==undefined||
      body.changes?.some(c=>c.kind==='discussion'&&c.value.comparisonId))requireConversations(declared);
    // A 5C client cannot explain the audience for answers and notes.
    // Only consider maps actually selected for this membership.
    const unsupported=q=>q&&(!capable||!catalog&&q.version!==PILOT_VERSION&&findQuestionnaire(q.version));
    if(snapshot.records.some(r=>r.kind==='map'&&r.ownerId===r.value.ownerId&&
      (r.ownerId===membershipId||r.value.visibility==='shared'&&r.value.questionnaire?.status!=='draft')&&unsupported(r.value.questionnaire))||
      body.changes?.some(c=>c.kind==='map'&&unsupported(c.value.questionnaire))||
      !capable&&body.questionnaireRevision!==undefined)throw updateNeeded();
    const questionnaireSetting=capable?checkedSetting(snapshot.questionnaireSetting,catalog):undefined;
    const inquiryCapable=declared.includes(INQUIRY_CAPABILITY);
    if(reading){
      const {workspace,ownedKeys,revisions}=projectCommunityWorkspace(snapshot,membershipId);
      requireInquirySupport(inquiryCapable,workspace.discussions);
      return {actor:{id:membershipId,name:person.name},workspace,ownedKeys,revisions,questionnaireSetting};
    }
    // On a write, scope the visible discussions without constructing a
    // workspace from draft maps that still need to pass replay validation.
    if(!inquiryCapable){
      const {records}=communityScope(snapshot,membershipId);
      requireInquirySupport(false,[],records.concat(body.changes||[]));
    }
    const changes=sharing?[sharingChange(snapshot,membershipId,body)]:body.changes;
    // A lost response may be retried after the exact batch was committed.
    // Check the current admission first, and never replay any record content.
    const owned=new Map(snapshot.records.filter(r=>r.ownerId===membershipId).map(r=>[accountKey(r.kind,r.id),r]));
    let projected;
    if(changes.every(change=>{
      const row=owned.get(accountKey(change.kind,change.id));
      if(row?.revision!==change.expectedRevision+1)return false;
      // Exact retries skip normal change validation. Never acknowledge an
      // unrecognized saved version or participant-supplied definition.
      if(change.kind==='map'){
        try{validateQuestionnaireMap(row.value);}catch{throw invalid();}
      }
      if(stableJSON(row.value)===stableJSON(change.value))return true;
      // After withdrawal, a retained copy can have protected provenance
      // absent from the author's form. Compare the exact visible edit too.
      if(change.kind!=='map')return false;
      projected??=new Map(projectCommunityWorkspace(snapshot,membershipId).workspace.maps.map(m=>[m.id,m]));
      return stableJSON(projected.get(change.id))===stableJSON(change.value);
    }))return {revision:snapshot.revision,replayed:true,
      revisions:Object.fromEntries(changes.map(c=>[accountKey(c.kind,c.id),c.expectedRevision+1]))};
    if(!sharing)await checkCopy(snapshot,membershipId,changes,owned,body.copySource);
    // Check availability only at the transition into this instrument.
    // Existing drafts and results remain editable after an organizer closes
    // intake. The snapshot revision also guards against a concurrent toggle.
    for(const change of changes){
      if(change.kind!=='map'||change.value.ownerId!==membershipId||!change.value.questionnaire)continue;
      const prior=owned.get(accountKey('map',change.id))?.value.questionnaire;
      if(prior)continue;
      const version=change.value.questionnaire.version;
      if(!findQuestionnaire(version)||body.questionnaireRevision===undefined)throw invalid();
      if(!questionnaireSetting.enabled||version!==questionnaireSetting.version||body.questionnaireRevision!==questionnaireSetting.revision)
        throw new AccountError('Questionnaire availability changed. Reopen this community before starting.',409);
    }
    let accepted;
    try{accepted=validateCommunityChanges(snapshot,membershipId,changes,{sharing});}
    catch(error){
      if(error instanceof AccountError&&error.status===409)throw conflict();
      if(error instanceof AccountError&&error.status===403)throw new AccountError('This change is unavailable in your community.',403);
      throw invalid();
    }
    try{
      prepareCommunityEvents(snapshot,membershipId,accepted,body.discussionAudience);
      // Never take a save witness from the request. The database only
      // issues one for a complete private map projection. Copies and
      // audience-dependent operations keep the original strict path.
      const witness=sharing||body.copySource||body.discussionAudience?undefined:snapshot.privateWitness;
      const result=await store.saveCommunityWorkspace(actor.id,scope,snapshot.revision,accepted,witness);
      const revisions={};
      for(const c of accepted){
        const key=accountKey(c.kind,c.id);
        if(result?.revisions?.[key]!==c.expectedRevision+1)throw new AccountError('Could not verify the community save.',503);
        revisions[key]=c.expectedRevision+1;
      }
      if(!Number.isSafeInteger(result.revision))throw new AccountError('Could not verify the community save.',503);
      return {revision:result.revision,revisions};
    }catch(error){if(!error.snapshotChanged)throw error;}
  }
  const busy=new AccountError('This community is busy. Try saving again. Your changes are still on this page.',409);
  busy.code='community_busy';
  throw busy;
}
