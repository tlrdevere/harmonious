import {AccountError,projectAccountWorkspace,validateAccountChanges} from './account-policy.mjs';
import {fields,revision,text,uuid} from './community-api.mjs';
import {accountClone,accountKey,stableJSON} from '../dist/account-model.mjs';
import {selectionContext} from '../dist/adoption.mjs';
import {discussionSource} from '../dist/discussion.mjs';
import {roots} from '../dist/data.mjs';

// All identities in this module are scoped to a period of membership.
// The database selects active, unblocked sources from one community. Never
// add records from a personal workspace to resolve a missing reference.
const same=(a,b)=>stableJSON(a)===stableJSON(b);
const typedId=(value,kind)=>typeof value==='string'&&value.startsWith(kind+'-')&&uuid(value.slice(kind.length+1));
const only=(value,...keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k));
const date=value=>typeof value==='string'&&value.length<=40&&Number.isFinite(Date.parse(value));
const name=value=>text(value,100);
function check(ok){
  if(!ok)throw new AccountError('Check the community map or Philosophy entry.',400);
}
function permitted(ok){
  if(!ok)throw new AccountError('This change is unavailable in this community.',403);
}
const indexRecords=records=>new Map(records.map(r=>[accountKey(r.kind,r.id),r.value]));
const nodeFields=['id','parent','kind','title','summary','details','confidence','structuralType','timeScope','sourceTitle','sourceUrl'];

function validateMap(map){
  check(only(map,'id','name','person','ownerId','mapType','visibility','revision','updatedAt','nodes','relations','philosophyNodes','questionnaire')
    &&name(map.name)&&date(map.updatedAt)&&Array.isArray(map.nodes)&&Array.isArray(map.relations)
    &&(map.philosophyNodes===undefined||Array.isArray(map.philosophyNodes)));
  for(const node of [...map.nodes,...map.philosophyNodes||[]]){
    const ordinary=node?.parent!==null&&node?.parent!=='philosophy';
    const answer=map.questionnaire?.status==='submitted'&&node?.parent!==null;
    check(only(node,...nodeFields,...ordinary?['ideaId','ideaVersion','copiedFrom','reuseMode']:[],
      ...answer?['questionnaireItem','questionnaireRating']:[])
      &&(node.parent===null?roots.includes(node.id)||node.id==='philosophy':typedId(node.id,'node'))
      &&['timeScope','sourceTitle','sourceUrl','structuralType'].every(k=>node[k]==null||typeof node[k]==='string')
      &&(node.confidence===undefined||node.confidence===null||typeof node.confidence==='number'));
    if(!ordinary)continue;
    check(typedId(node.ideaId,'idea')&&revision(node.ideaVersion)&&['original','linked','adapted'].includes(node.reuseMode));
    // A copied or co-signed placement carries wording, never a rating by
    // its new author. The pilot model validates item, frame and rating.
    if(node.questionnaireItem!==undefined)check(node.reuseMode==='original'&&!node.copiedFrom);
    const ref=node.copiedFrom;
    if(ref!=null)check(fields(ref,'mapId','nodeId','ideaId','version')&&typedId(ref.ideaId,'idea')&&revision(ref.version));
  }
  for(const edge of map.relations)check(only(edge,'id','from','to','type','note')&&typedId(edge.id,'relation')
    &&typeof edge.type==='string'&&(edge.note===undefined||typeof edge.note==='string'));
}

function validateRecord({kind,id,value:v,expectedRevision},actor){
  check(typedId(id,kind)&&v?.id===id&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0);
  if(kind==='map'){
    permitted(v.ownerId===actor);
    validateMap(v);
  }else if(kind==='idea'){
    check(fields(v,'id','originMapId','originNodeId','versions')&&Array.isArray(v.versions));
    for(const item of v.versions)check(fields(item,'version','content','createdAt')&&date(item.createdAt)
      &&fields(item.content,'kind','title','summary','details','timeScope','sourceTitle','sourceUrl','frame')
      &&typeof item.content.kind==='string');
  }else if(kind==='definition'){
    permitted(v.authorId===actor&&!Object.hasOwn(v,'copiedFrom'));
    check(fields(v,'id','type','authorId','status','versions')&&Array.isArray(v.versions));
    for(const item of v.versions)check(fields(item,'version','title','body','createdAt')&&date(item.createdAt));
  }else if(kind==='discussion'){
    // Context is the existing attachment format for selected Philosophy
    // versions. Conversation messages and cross-map targets are out of scope.
    permitted(v.kind==='context'&&v.action==='context'&&v.authorId===actor&&v.comparisonId===null
      &&v.other===null&&v.layer===null&&['node','edge'].includes(v.target?.type));
    check(fields(v,'id','authorId','comparisonId','kind','action','target','other','body','targetLabel','layer',
      'status','createdAt','updatedAt','version','history','definitionRefs','sourceSnapshots')
      &&fields(v.target,'type','mapId',v.target.type==='node'?'nodeId':'edgeId')
      &&date(v.createdAt)&&date(v.updatedAt)&&Array.isArray(v.history)&&Array.isArray(v.definitionRefs)
      &&(v.status==='active'?v.definitionRefs.length>0:v.definitionRefs.length===0));
  }else if(kind==='endorsement'){
    permitted(v.participantId===actor&&v.method==='authenticated');
    check(only(v,'id','participantId','sourceMapId','sourceMapName','scope','anchorId','entries','context',
      'scopeNodeIds','createdAt','status','replacesId','method','endedAt')&&Array.isArray(v.entries)
      &&date(v.createdAt)&&(v.status==='active'?v.endedAt===undefined:date(v.endedAt))
      &&(v.replacesId===null||typedId(v.replacesId,'endorsement')));
    for(const e of v.entries)check(fields(e,'sourceNodeId','ideaId','version','targetMapId','targetNodeId'));
  }else permitted(false);
}

function matchesSource(nodes,ref){
  const n=nodes.get(ref.mapId)?.get(ref.nodeId);
  return n&&n.ideaId===ref.ideaId&&n.ideaVersion===ref.version;
}

function authorized(snapshot,actor){
  const records=accountClone(snapshot.records);
  const maps=records.filter(r=>r.kind==='map'&&(r.ownerId===actor||
    r.value.visibility==='shared'&&r.value.questionnaire?.status!=='draft')).map(r=>r.value);
  const nodes=new Map(maps.map(m=>[m.id,new Map(m.nodes.map(n=>[n.id,n]))]));
  const people=new Set([actor,...maps.map(m=>m.ownerId)]);
  const visible=[];
  for(const r of records){
    const v=r.value;
    if(r.kind==='map'){
      if(!nodes.has(r.id))continue;
      for(const n of v.nodes)if(n.copiedFrom&&!matchesSource(nodes,n.copiedFrom))delete n.copiedFrom;
    }else if(r.kind==='idea'){
      // Preserve exact linked wording already placed on an accessible map,
      // without revealing a hidden author's map or node identifier.
      if(r.ownerId!==actor&&!nodes.get(v.originMapId)?.has(v.originNodeId)){
        v.originMapId='';v.originNodeId='';
      }
    }else if(r.kind==='definition'){
      if(r.ownerId!==actor)continue;
    }else if(r.kind==='discussion'){
      if(v.kind!=='context'||!nodes.has(v.target.mapId))continue;
      if(r.ownerId!==actor){
        const source=discussionSource({maps},v.target);
        if(!source||v.status!=='active'||source.map.ownerId!==r.ownerId)continue;
        // The author can edit the attachment with its history intact. A
        // reader gets just the selected wording, even after a private edit.
        delete v.sourceSnapshots;
        v.version=1;v.history=[];v.targetLabel=source.label;
      }
    }else if(r.kind==='endorsement'){
      if(!nodes.has(v.sourceMapId))continue;
      if(r.ownerId!==actor){
        const source=maps.find(m=>m.id===v.sourceMapId);
        if(source.visibility!=='shared'||v.status!=='active'||v.entries.some(e=>
          !matchesSource(nodes,{...e,mapId:v.sourceMapId,nodeId:e.sourceNodeId})))continue;
        v.sourceMapName=source.name;
        v.context=selectionContext(source,v.entries.map(e=>e.sourceNodeId));
        v.scopeNodeIds=v.entries.map(e=>e.sourceNodeId);
        v.replacesId=null;
        people.add(v.participantId);
      }
    }else continue;
    visible.push(r);
  }
  return {nodes,scope:{...snapshot,records:[...visible,...records.filter(r=>r.kind==='profile'&&people.has(r.id))]}};
}

export function projectCommunityWorkspace(snapshot,actor){
  const {scope}=authorized(snapshot,actor);
  return projectAccountWorkspace(scope,actor);
}

// Validate all provenance against the pre-save view. A guessed ID, stale
// page or submitted payload cannot authorize a new placement or attribution.
function validatePlacement(map,node,old,idea,nodes,stored){
  const samePlacement=old&&old.ideaId===node.ideaId&&old.ideaVersion===node.ideaVersion;
  const ref=node.copiedFrom;
  if(node.reuseMode==='linked'){
    if(!samePlacement){
      permitted(ref&&ref.mapId!==map.id&&ref.ideaId===node.ideaId);
      permitted(ref.version===node.ideaVersion&&matchesSource(nodes,ref));
    }
  }else{
    permitted(idea?.originMapId===map.id&&idea.originNodeId===node.id);
  }
  if(!ref||same(old?.copiedFrom,ref))return;
  // An author can fork an existing placement after its original changed.
  // Preserve only the exact earlier attribution.
  if(old?.reuseMode==='linked'&&node.reuseMode==='adapted'&&same(stored?.copiedFrom,ref))return;
  permitted(ref.mapId!==map.id&&matchesSource(nodes,ref));
}

export function validateCommunityChanges(snapshot,actor,changes,{sharing=false}={}){
  check(Array.isArray(changes)&&changes.length>0&&changes.length<=500);
  const {scope,nodes}=authorized(snapshot,actor);
  const saved=indexRecords(snapshot.records),before=indexRecords(scope.records),candidate=new Map(before);
  const input=accountClone(changes);
  const mapChanges=new Set();
  for(const c of input){
    check(fields(c,'kind','id','value','expectedRevision'));
    validateRecord(c,actor);
    const key=accountKey(c.kind,c.id),old=before.get(key);
    if(sharing){
      permitted(input.length===1&&c.kind==='map'&&old&&old.visibility!==c.value.visibility
        &&same(c.value,{...saved.get(key),visibility:c.value.visibility}));
      c.value={...old,visibility:c.value.visibility};
    }else if(c.kind==='map'){
      if(old?.ownerId===actor&&c.expectedRevision!==scope.records.find(r=>r.kind==='map'&&r.id===c.id).revision)
        throw new AccountError('The saved map changed. Review it before saving.',409);
      permitted(c.value.visibility===(old?.visibility||'private'));
      mapChanges.add(c.id);
    }
    candidate.set(key,c.value);
  }
  for(const {kind,id,value:v} of input){
    const old=before.get(accountKey(kind,id));
    if(kind==='map'){
      const prior=nodes.get(id);
      const stored=new Map(saved.get(accountKey('map',id))?.nodes.map(n=>[n.id,n]));
      for(const n of v.nodes)if(n.parent!==null){
        validatePlacement(v,n,prior?.get(n.id),candidate.get(accountKey('idea',n.ideaId)),nodes,stored.get(n.id));
      }
    }else if(kind==='idea'){
      const map=candidate.get(accountKey('map',v.originMapId));
      permitted(map?.ownerId===actor&&map.nodes.some(n=>n.id===v.originNodeId&&n.ideaId===v.id&&n.ideaVersion===v.versions.length));
    }else if(kind==='discussion'){
      // A Philosophy attachment changes what this map publishes. Require the
      // exact reviewed map revision even when no map wording has changed.
      permitted(mapChanges.has(v.target.mapId));
      const map=candidate.get(accountKey('map',v.target.mapId));
      const source=map&&discussionSource({maps:[map]},v.target);
      permitted(source&&map.ownerId===actor&&v.targetLabel===(old?.targetLabel||source.label));
      check(v.version===(old?.version||0)+1);
      for(const item of candidate.values())if(item.kind==='context'&&item.id!==id)permitted(!same(item.target,v.target));
    }else if(kind==='endorsement'&&!old){
      const source=nodes.get(v.sourceMapId);
      permitted(source&&(v.anchorId===null||source.has(v.anchorId)));
    }
  }
  const accepted=validateAccountChanges(scope,actor,input);
  // Hidden provenance was omitted from the browser's editable copy. Restore
  // only previously saved references on unchanged placements, never replay a
  // hidden reference onto a new node or copy it into a different map.
  for(const c of accepted)if(c.kind==='map'){
    const stored=saved.get(accountKey('map',c.id));
    if(!stored)continue;
    const original=new Map(stored.nodes.map(n=>[n.id,n]));
    for(const n of c.value.nodes){
      const prior=original.get(n.id);
      if(prior?.copiedFrom&&!n.copiedFrom&&prior.ideaId===n.ideaId&&prior.ideaVersion===n.ideaVersion
        &&!nodes.get(c.id)?.get(n.id)?.copiedFrom)
        n.copiedFrom=prior.copiedFrom;
    }
  }
  return accepted;
}
