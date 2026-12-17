import {AccountError,projectAccountWorkspace} from './account-policy.mjs';
import {stableJSON} from '../dist/account-model.mjs';
import {DISCUSSION_LABELS} from '../dist/discussion.mjs';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const id=value=>typeof value==='string'&&value.length>0&&value.length<=200;
const shape=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
function requireSafety(condition,message='Invalid safety request.',status=400){
  if(!condition)throw new AccountError(message,status);
}
// Each permission requires its own server binding pinned to the owner.
// Enabling inspection alone must never open an inbox or accept reports.
function pinnedAdmin(env,id){
  return uuid(id)&&id===env.TEST_ACCOUNT_ADMIN_ID?id:null;
}
export function safetySettings(env,actor){
  const reports=pinnedAdmin(env,env.REPORT_ADMIN_ID);
  const moderation=pinnedAdmin(env,env.MODERATION_ADMIN_ID);
  const authorized=id=>!!id&&!actor.testAccount&&id===actor.id;
  return {reporting:!!reports,reviewer:authorized(reports),
    moderation:!!moderation,inspector:authorized(moderation)};
}

const reasons=['Harassment','Threats','Private information','Spam','Other'];
const excerpt=value=>{
  const chars=Array.from(value||'');
  return chars.length>1200?chars.slice(0,1200).join('')+'…':chars.join('');
};
const fingerprint=async evidence=>{
  const bytes=new TextEncoder().encode(stableJSON(evidence));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
};
// Derive the evidence again on submission. Never accept an author's identity,
// another person's text, private context, attachments or an entire transcript
// from the browser. The preview also limits what can reach a reviewer.
function evidenceFor(workspace,actorId,{target,reason,note}){
  requireSafety(reasons.includes(reason)&&typeof note==='string'&&note.length<=500&&!note.includes('\0'));
  const missing='This item is unavailable. Refresh your maps before trying again.';
  let authorId,title,text;
  if(target?.kind==='node'){
    requireSafety(shape(target,['kind','mapId','nodeId'])&&id(target.mapId)&&id(target.nodeId));
    const map=workspace.maps.find(m=>m.id===target.mapId&&!m.unavailable&&m.visibility==='shared');
    const node=map?.nodes.find(n=>n.id===target.nodeId);
    requireSafety(node,missing,404);
    authorId=map.ownerId;title=node.title;
    text=[node.summary,node.details,node.sourceTitle,node.sourceUrl].filter(Boolean).join('\n');
  }else{
    requireSafety(shape(target,['kind','id'])&&target.kind==='discussion'&&id(target.id));
    const item=workspace.discussions.find(r=>r.id===target.id&&r.status==='active');
    requireSafety(item,missing,404);
    authorId=item.authorId;
    title=DISCUSSION_LABELS[item.action]||'Conversation entry';
    text=[item.body,item.interaction?.otherText,item.reflection?.nextStep,item.referenceUrl].filter(Boolean).join('\n');
  }
  requireSafety(authorId!==actorId,'Choose another member’s contribution.',403);
  function participant(personId){
    const person=workspace.participants.find(p=>p.id===personId);
    requireSafety(person,missing,404);
    return {id:person.id,name:person.name};
  }
  return {reporter:participant(actorId),author:participant(authorId),target,
    title:excerpt(title),text:excerpt(text),reason,note:note.trim()};
}

// Never lift a block for the normal workspace, downloads or contact. This
// separate, admin-only projection returns just the words of current shares.
async function inspectShared(store,actor,command,input){
  const list=command==='shared';
  requireSafety(list
    ?shape(input,['actorId','query','offset'])&&typeof input.query==='string'&&input.query.length<=100&&Number.isSafeInteger(input.offset)&&input.offset>=0
    :shape(input,['actorId','mapId'])&&id(input.mapId));
  const snapshot=await store.accountSnapshot(actor.id);
  const {workspace}=projectAccountWorkspace({...snapshot,blockedIds:[],blockedMapIds:[]},actor.id);
  const names=new Map(workspace.participants.map(p=>[p.id,p.name]));
  const maps=workspace.maps.filter(m=>m.visibility==='shared'&&!m.unavailable&&!m.deletedAt&&
    m.questionnaire?.status!=='draft'&&m.ownerId!==actor.id&&names.has(m.ownerId));
  const summary=m=>({id:m.id,name:m.name,owner:{id:m.ownerId,name:names.get(m.ownerId)}});
  if(list){
    const query=input.query.trim().toLowerCase();
    const selected=maps.filter(m=>[m.name,names.get(m.ownerId)].some(text=>text.toLowerCase().includes(query)))
      .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
    return {items:selected.slice(input.offset,input.offset+25).map(summary),more:selected.length>input.offset+25};
  }
  const map=maps.find(m=>m.id===input.mapId);
  requireSafety(map,'This shared map is no longer available.',404);
  return {...summary(map),nodes:map.nodes.map(({title,summary,details,sourceTitle,sourceUrl})=>
    ({title,summary,details,sourceTitle,sourceUrl}))};
}

export async function handleSafety(store,env,actor,command,input){
  requireSafety(store.block&&store.report&&store.accountSnapshot,'Safety controls are unavailable.',503);
  requireSafety(input?.actorId===actor.id,'The signed-in account changed. Reopen Harmonious and try again.',409);
  const settings=safetySettings(env,actor);
  if(command==='list'){
    requireSafety(shape(input,['actorId']));
    const snapshot=await store.accountSnapshot(actor.id);
    return {blockedMembers:(snapshot.blockedMembers||[]).map(({id,name})=>({id,name})),...settings};
  }
  if(command==='block'){
    requireSafety(shape(input,['actorId','targetId','blocked'])&&uuid(input.targetId)&&input.targetId!==actor.id&&typeof input.blocked==='boolean');
    const result=await store.block(actor.id,input.targetId,input.blocked);
    requireSafety(result?.blocked===input.blocked,'Could not confirm the change. Check Safety before trying again.',503);
    return {blocked:input.blocked};
  }
  if(command==='shared'||command==='inspect'){
    requireSafety(settings.inspector,'This review is unavailable.',403);
    return inspectShared(store,actor,command,input);
  }
  if(['queue','resolve','acknowledge'].includes(command)){
    requireSafety(settings.reviewer,'This review is unavailable.',403);
    if(command!=='queue'){
      requireSafety(shape(input,['actorId','id'])&&uuid(input.id));
      const result=await store.report(actor.id,command,{id:input.id});
      requireSafety(result?.removed===true,'Could not confirm removal. Reopen the inbox.',409);
      return {removed:true};
    }
    const {after}=input;
    requireSafety(shape(input,['actorId'])||(
      shape(input,['actorId','after'])&&shape(after,['id','createdAt'])&&uuid(after.id)&&
      typeof after.createdAt==='string'&&after.createdAt.length<=40&&Number.isFinite(Date.parse(after.createdAt))
    ));
    const {items}=await store.report(actor.id,'queue',after?{after}:{});
    return {items:items.slice(0,50),more:items.length>50};
  }
  requireSafety(['preview','report'].includes(command),'Not found.',404);
  const submit=command==='report';
  const fields=['actorId','target','reason','note',...(submit?['proof']:[])];
  requireSafety(shape(input,fields)||submit&&shape(input,[...fields,'sendToAuthor'])&&input.sendToAuthor===true);
  for(let attempt=0;attempt<3;attempt++){
    const snapshot=await store.accountSnapshot(actor.id);
    const {workspace}=projectAccountWorkspace(snapshot,actor.id);
    const evidence=evidenceFor(workspace,actor.id,input);
    const adminId=pinnedAdmin(env,env.REPORT_ADMIN_ID);
    const canSend=!!adminId&&adminId!==actor.id;
    const direct=adminId===evidence.author.id;
    // Bind consent to this exact recipient as well as the approved content.
    const proof=await fingerprint({evidence,adminId});
    if(!submit){
      const enabled=canSend&&(await store.report(actor.id,'available',{
        authorId:evidence.author.id,target:evidence.target,adminId
      }))?.available===true;
      return {evidence,proof,enabled,direct:enabled&&direct};
    }
    const unavailable='The admin can’t review this report. Nothing was submitted.';
    requireSafety(canSend,unavailable,403);
    requireSafety(input.proof===proof,'The item or recipient changed. Preview again before sending.',409);
    requireSafety(direct===(input.sendToAuthor===true),'Check who will receive this report and confirm your choice.',409);
    try{
      const result=await store.report(actor.id,'submit',{generation:snapshot.revision,evidence,proof,adminId,sendToAuthor:direct});
      requireSafety(result?.available!==false,unavailable,403);
      requireSafety(!result?.limited,'You have reached the hourly limit for reports. Please try again later.',429);
      requireSafety(result?.submitted===true,'The report could not be confirmed.',503);
      return {submitted:true};
    }catch(error){if(!error.snapshotChanged)throw error;}
  }
  throw new AccountError('The workspace changed. Please review the item again.',409);
}
