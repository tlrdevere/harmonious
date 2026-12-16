import {roots} from './data.mjs';
import {questionnaireNodeSummary} from './questionnaire-model.mjs';

export const IDEA_PAGE_SIZE=20;

// Discovery can only narrow the current, access-filtered workspace. A draft
// is never discoverable, even if a stale copy still reports it as shared.
function discoveryMapAvailable(map){
  return map?.visibility==='shared'&&!map.unavailable&&!map.deletedAt&&
    (!map.questionnaire||map.questionnaire.status==='submitted');
}

export function sharedDiscoveryMaps(workspace,actorId){
  if(!actorId)return [];
  return workspace.maps.filter(map=>discoveryMapAvailable(map)&&
    (map.ownerId!==actorId||map.questionnaire?.status==='submitted'));
}

const discoveryText=text=>text.normalize('NFKC').toLowerCase();
const discoveryNames=new Intl.Collator('en',{sensitivity:'base',numeric:true});

function* discoveryIdeas(map,terms,frame){
  if(!Array.isArray(map.nodes))return;
  // Parents can follow their children in saved order. Index only as far as
  // each lookup needs, and memoize ancestor paths within this map and page.
  const byId=new Map(),frames=new Map();
  let indexed=0;
  function lookup(id){
    while(!byId.has(id)&&indexed<map.nodes.length){
      const node=map.nodes[indexed++];
      if(node?.id)byId.set(node.id,node);
    }
    return byId.get(id);
  }
  function frameFor(node){
    const path=[];
    while(node&&!frames.has(node.id)){
      if(node.parent===null){
        frames.set(node.id,roots.includes(node.id)?node.id:null);
        break;
      }
      frames.set(node.id,null); // Reaching this node again means a cycle.
      path.push(node.id);
      node=lookup(node.parent);
    }
    const result=frames.get(node?.id)||null;
    for(const id of path)frames.set(id,result);
    return result;
  }
  for(const node of map.nodes){
    if(!node?.id||!node.parent)continue;
    const summary=questionnaireNodeSummary(node);
    if(terms.length){
      const text=discoveryText((node.title||'')+' '+(summary||''));
      if(!terms.every(term=>text.includes(term)))continue;
    }
    const parent=lookup(node.parent),root=frameFor(parent);
    if(!root||frame!=='all'&&frame!==root)continue;
    yield {map,node,frame:root,parentTitle:parent.parent===null?'':parent.title,summary};
  }
}

export function ideaPage(maps,{query='',frame='all',limit=IDEA_PAGE_SIZE,include=null}={}){
  const terms=discoveryText(query).split(/\s+/).filter(Boolean),items=[];
  const size=Number.isSafeInteger(limit)&&limit>=0?limit:IDEA_PAGE_SIZE;
  let seen=0;
  // Sort maps only. Take one match per map per round, preserving saved node
  // order, and stop at the first match beyond the requested prefix.
  let active=maps.filter(discoveryMapAvailable)
    .sort((a,b)=>discoveryNames.compare(a.name,b.name)||(a.id===b.id?0:a.id<b.id?-1:1))
    .map(map=>discoveryIdeas(map,terms,frame));
  while(active.length){
    const next=[];
    for(const ideas of active){
      const {value,done}=ideas.next();
      if(done)continue;
      seen++;
      // On return a new map may have pushed the selected result past the
      // old boundary. Only expand the page if the pair still matches.
      if(include&&value.map.id===include.mapId&&value.node.id===include.nodeId){
        if(seen>size)return ideaPage(maps,{query,frame,limit:Math.ceil(seen/IDEA_PAGE_SIZE)*IDEA_PAGE_SIZE});
        include=null;
      }
      if(seen<=size)items.push(value);
      else if(!include)return {items,more:true};
      next.push(ideas);
    }
    active=next;
  }
  return {items,more:seen>size};
}
