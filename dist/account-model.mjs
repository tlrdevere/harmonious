// Account storage is separate from the facilitator-operated file format.
export const DELETED_SOURCE_NAME='[Deleted User]';
export const LARGE_LIBRARY_CAPABILITY='large-library-v1';
export const LARGE_ROSTER_CAPABILITY='large-roster-v1';
export const INQUIRY_CAPABILITY='inquiry-checks-v1';
export const SCOPED_RECORDS_CAPABILITY='scoped-records-v1';
export const accountKey=(kind,id)=>JSON.stringify([kind,id]);
export const accountClone=value=>JSON.parse(JSON.stringify(value));
export function stableJSON(value){
  if(Array.isArray(value))return '['+value.map(stableJSON).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stableJSON(value[k])).join(',')+'}';
  return JSON.stringify(value);
}
// Compare exactly what a reader reviewed, without sending the source map
// back to the server or exposing its owner's private revision history.
export async function mapFingerprint(map){
  const bytes=new TextEncoder().encode(stableJSON(map));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function ownedAccountRecords(workspace,actorId,ownedKeys=[]){
  const known=new Set(ownedKeys),maps=workspace.maps.filter(m=>m.ownerId===actorId&&!m.unavailable&&!m.deletedAt),mapIds=new Set(maps.map(m=>m.id)),records=[];
  const add=(kind,value)=>records.push({kind,id:value.id,value:accountClone(value)});
  const person=workspace.participants.find(p=>p.id===actorId);if(person)add('profile',person);
  for(const m of maps)add('map',m);
  for(const i of workspace.ideas)if(mapIds.has(i.originMapId)||known.has(accountKey('idea',i.id)))add('idea',i);
  for(const e of workspace.endorsements)if(e.participantId===actorId){const value=accountClone(e);for(const entry of value.entries)delete entry.serverIssue;add('endorsement',value);}
  for(const thread of workspace.comparisonThreads||[])add('comparison_thread',thread);
  for(const c of workspace.comparisons)add('comparison',c);
  for(const node of workspace.argumentNodes||[])if(node.authorId===actorId)add('argument_node',node);
  for(const edge of workspace.argumentEdges||[])if(edge.authorId===actorId)add('argument_edge',edge);
  for(const item of workspace.discussions||[])if(item.authorId===actorId)add('discussion',item);
  for(const d of workspace.definitions||[])if(d.authorId===actorId)add('definition',d);
  return records;
}
export function accountChanges(records,baseline,revisions){
  return records.filter(r=>stableJSON(r.value)!==stableJSON(baseline.get(accountKey(r.kind,r.id))))
    .map(r=>({...r,expectedRevision:revisions[accountKey(r.kind,r.id)]||0}));
}
export function exceedsGroupLimit(records,limit,group){
  if(records.length<=limit)return false;
  const counts=new Map();
  for(const record of records){
    const key=group(record),count=(counts.get(key)||0)+1;
    if(count>limit)return true;
    counts.set(key,count);
  }
  return false;
}
