import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';
import {fields,revision,uuid,text} from './community-api.mjs';
import {membershipConfigured,membershipEnabled} from './community-membership.mjs';
import {validateCommunityChanges,projectCommunityWorkspace} from './community-policy.mjs';
import {accountKey,stableJSON} from '../dist/account-model.mjs';

const unavailable=()=>new AccountError('This community is unavailable.',404);
const invalid=()=>new AccountError('Check the community workspace request.',400);
const conflict=()=>new AccountError('This item changed. Check the saved version in this community before trying again.',409);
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
function sharingChange(snapshot,memberId,{mapId,visibility,expectedRevision}){
  const map=snapshot.records.find(r=>r.kind==='map'&&r.id===mapId&&r.ownerId===memberId);
  if(!map||map.value.ownerId!==memberId)throw unavailable();
  if(map.revision!==expectedRevision&&map.revision!==expectedRevision+1)throw conflict();
  if(map.revision===expectedRevision&&map.value.visibility===visibility)throw conflict();
  // Publishing is always a choice about the exact saved map being reviewed.
  // Never attach unsaved node changes to an audience change.
  return {kind:'map',id:mapId,expectedRevision,value:{...map.value,visibility}};
}

export async function handleCommunityWorkspace(request,env,actor,store,declared){
  if(!membershipConfigured(env))throw unavailable();
  if(!membershipEnabled(env,actor)||request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('Use your own verified account to open a community.',403);
  if(!declared.includes('community-workspace-v1'))throw new AccountError('Refresh Harmonious to use community maps.',409);
  const {pathname,searchParams}=new URL(request.url),[, , ,communityId,part]=pathname.split('/');
  const reading=request.method==='GET',sharing=part==='sharing';
  if(!uuid(communityId))throw unavailable();
  if(sharing?request.method!=='POST':!['GET','PUT'].includes(request.method))
    throw new AccountError('Method not allowed.',405);
  const body=reading?scopeFromURL(searchParams):await accountBody(request,sharing?4096:2_000_000);
  if(!reading&&(searchParams.size||!fields(body,...scopeKeys,...(sharing?['mapId','visibility','expectedRevision']:['changes']))))
    throw invalid();
  const {membershipId,permissionRevision}=body;
  if(!uuid(membershipId)||!revision(permissionRevision))throw invalid();
  const scope={communityId,membershipId,permissionRevision};
  if(sharing){
    if(!text(body.mapId,200)||!revision(body.expectedRevision)||!['shared','private'].includes(body.visibility))throw invalid();
  }else if(!reading)validateBatch(body.changes);

  for(let attempt=0;attempt<4;attempt++){
    const snapshot=await store.communitySnapshot(actor.id,scope,body.changes||[]);
    if(snapshot.communityId!==communityId||snapshot.membershipId!==membershipId||
      snapshot.permissionRevision!==permissionRevision)throw unavailable();
    const person=snapshot.records.find(r=>r.kind==='profile'&&r.id===membershipId)?.value;
    if(!text(person?.name,100))throw unavailable();
    if(reading){
      const {workspace,ownedKeys,revisions}=projectCommunityWorkspace(snapshot,membershipId);
      return {actor:{id:membershipId,name:person.name},workspace,ownedKeys,revisions};
    }
    const changes=sharing?[sharingChange(snapshot,membershipId,body)]:body.changes;
    // A lost response may be retried after the exact batch was committed.
    // Check the current admission first, and never replay any record content.
    const owned=new Map(snapshot.records.filter(r=>r.ownerId===membershipId).map(r=>[accountKey(r.kind,r.id),r]));
    let projected;
    if(changes.every(change=>{
      const row=owned.get(accountKey(change.kind,change.id));
      if(row?.revision!==change.expectedRevision+1)return false;
      if(stableJSON(row.value)===stableJSON(change.value))return true;
      // After withdrawal, a retained copy can have protected provenance
      // absent from the author's form. Compare the exact visible edit too.
      if(change.kind!=='map')return false;
      projected??=new Map(projectCommunityWorkspace(snapshot,membershipId).workspace.maps.map(m=>[m.id,m]));
      return stableJSON(projected.get(change.id))===stableJSON(change.value);
    }))return {revision:snapshot.revision,replayed:true,
      revisions:Object.fromEntries(changes.map(c=>[accountKey(c.kind,c.id),c.expectedRevision+1]))};
    let accepted;
    try{accepted=validateCommunityChanges(snapshot,membershipId,changes,{sharing});}
    catch(error){
      if(error instanceof AccountError&&error.status===409)throw conflict();
      if(error instanceof AccountError&&error.status===403)throw new AccountError('This change is unavailable in your community.',403);
      throw invalid();
    }
    try{
      const result=await store.saveCommunityWorkspace(actor.id,scope,snapshot.revision,accepted);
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
  throw conflict();
}
