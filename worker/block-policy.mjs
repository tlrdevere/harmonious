import {accountKey,stableJSON} from '../dist/account-model.mjs';

// These IDs are for the Worker only. Both directions of a block have the same
// effect. A map may already be private or deleted and absent from the page.
export function blockScope(snapshot){
  if(!snapshot.blockedIds?.length&&!snapshot.blockedMapIds?.length)return null;
  const people=new Set(snapshot.blockedIds),maps=new Set(snapshot.blockedMapIds);
  const ideas=new Map(),threads=new Set(),proposals=new Set();
  const records=snapshot.records||[];
  for(const map of snapshot.unavailableMaps||[])if(people.has(map.ownerId))maps.add(map.id);
  for(const r of records)if(r.kind==='map'&&people.has(r.ownerId))maps.add(r.id);
  for(const r of records){
    const v=r.value;
    if(r.kind==='idea'&&(people.has(r.ownerId)||maps.has(v.originMapId)))ideas.set(r.id,v);
    if(r.kind==='comparison'||r.kind==='comparison_thread'){
      if(maps.has(v.aMapId)||maps.has(v.bMapId)||v.participants?.some(id=>people.has(id)))
        (r.kind==='comparison'?proposals:threads).add(r.id);
    }
  }
  return {people,maps,ideas,threads,proposals};
}

// An existing placement belongs to its current map owner. Keep its precise
// source version available for editing, never a new version or new placement
// obtained by submitting a stale copy request against a now-hidden source.
function allowedMap(change,old,scope,pending){
  if(!Array.isArray(change.nodes))return false;
  const byNode=new Map((old?.nodes||[]).map(n=>[n.id,n]));
  for(const node of change.nodes){
    if(!node)return false;
    const previous=byNode.get(node.id);
    if(scope.ideas.has(node.ideaId)&&
       (previous?.ideaId!==node.ideaId||previous.ideaVersion!==node.ideaVersion))return false;
    const copy=node.copiedFrom;
    if(!copy||!scope.maps.has(copy.mapId))continue;
    if(stableJSON(previous?.copiedFrom)===stableJSON(copy))continue;
    // Editing linked wording turns it into an independent local idea.
    const source=scope.ideas.get(copy.ideaId);
    if(!source||previous?.ideaId!==copy.ideaId||previous.ideaVersion!==copy.version||
       source.originMapId!==copy.mapId||source.originNodeId!==copy.nodeId)return false;
  }
  // A map receipt may be the only remaining reference to an interaction.
  // Keep existing applications, but don't apply a now-hidden message afresh.
  if(change.interactionApplications){
    if(!Array.isArray(change.interactionApplications))return false;
    const existing=new Set((old?.interactionApplications||[]).map(r=>r.interactionId));
    for(const receipt of change.interactionApplications){
      if(!receipt?.interactionId)return false;
      if(!existing.has(receipt.interactionId))pending.push(receipt.interactionId);
    }
  }
  return true;
}

export function allowsBlockChanges(snapshot,actorId,changes){
  const scope=blockScope(snapshot);
  if(!scope)return true;
  const {people,maps,threads,proposals}=scope;
  if(people.has(actorId)||!Array.isArray(changes))return false;
  const saved=new Map((snapshot.records||[]).map(r=>[accountKey(r.kind,r.id),r]));
  // Follow references to hidden messages, even when a new response contains
  // only a parent entry ID. Check the saved history of edited citations too.
  const pending=[];
  function available(value){
    if(!value||typeof value!=='object')return true;
    if(maps.has(value.mapId)||maps.has(value.aMapId)||maps.has(value.bMapId)||
       maps.has(value.originMapId)||maps.has(value.sourceMapId)||maps.has(value.targetMapId)||
       threads.has(value.comparisonId)||proposals.has(value.proposalId)||
       people.has(value.authorId)||people.has(value.participantId)||people.has(value.recipientId))return false;
    if(value.entryId)pending.push(value.entryId);
    if(value.disputeId)pending.push(value.disputeId);
    return Object.values(value).every(available);
  }
  const valid=changes.every(change=>{
    if(!change?.value)return false;
    const {kind,id,value}=change,old=saved.get(accountKey(kind,id));
    if(old&&people.has(old.ownerId))return false;
    if(kind==='map')return !maps.has(id)&&allowedMap(value,old?.value,scope,pending);
    if(kind==='definition'&&old)return true; // Own copies have immutable attribution.
    // Normal validation still enforces an exact withdrawal by the signer.
    if(kind==='endorsement'&&value.status==='withdrawn'&&old?.ownerId===actorId)return true;
    if(kind==='discussion')pending.push(id);
    return available(value);
  });
  if(!valid)return false;
  const checked=new Set();
  while(pending.length){
    const id=pending.pop();
    if(checked.has(id))continue;
    checked.add(id);
    const record=saved.get(accountKey('discussion',id));
    if(record&&!available(record.value))return false;
  }
  return true;
}
