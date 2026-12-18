// One currently readable questionnaire map per participant. The caller
// projects access and versions before passing just the selected ratings.
// No co-sign, discussion, point on a compass or missing answer casts a vote.
export const CONSENSUS_MAX_PEOPLE=40;
const maxGroups=100,maxVisits=5000;

function normalizeScope({items,required=[],mode='inclusive',threshold=100,minimum=1,alignment='exact'}){
  // The publication process supports up to 30 statements per questionnaire.
  if(!Array.isArray(items)||!items.length||items.length>30||new Set(items).size!==items.length||
    !items.every(id=>Number.isSafeInteger(id)&&id>0))
    throw Error('Select between 1 and 30 distinct statements.');
  if(!Array.isArray(required)||required.length>items.length||new Set(required).size!==required.length||
    !required.every(id=>items.includes(id)))
    throw Error('Select required statements within the current scope.');
  if(!['inclusive','exclusive'].includes(mode))throw Error('Choose inclusive or exclusive matching.');
  if(!['exact','direction'].includes(alignment))throw Error('Choose exact ratings or the same direction.');
  if(![90,100].includes(threshold))throw Error('Choose 90% or 100% alignment.');
  if(!Number.isInteger(minimum)||minimum<1||minimum>items.length)
    throw Error('Choose a minimum overlap within the selected statements.');
  return {items,required:new Set(required),mode,threshold,minimum,alignment};
}

function selectedRatings(people,items){
  if(!Array.isArray(people)||people.length>CONSENSUS_MAX_PEOPLE)
    throw Error('Select up to '+CONSENSUS_MAX_PEOPLE+' people at a time.');
  const ids=new Set(),selected=[];
  for(const person of people){
    const {id,ratings,version}=person||{};
    if(typeof id!=='string'||!id.trim()||!ratings||typeof ratings!=='object'||Array.isArray(ratings))
      throw Error('Choose an available map for each person.');
    if(ids.has(id))throw Error('Choose one map per person.');
    if(version!==people[0].version)throw Error('Choose maps from the same questionnaire version.');
    ids.add(id);
    const values=items.map(item=>{
      const rating=Object.hasOwn(ratings,item)?ratings[item]:null;
      if(rating==null)return null;
      if(!Number.isInteger(rating)||rating<1||rating>5)
        throw Error('A selected rating is invalid. Reopen the maps before comparing.');
      return rating;
    });
    selected.push({id,values});
  }
  return selected.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}

function compareRatings(left,right,scope){
  let matched=0,missing=0,opposed=0,requiredMissing=false;
  const items=scope.items.map((id,index)=>{
    const a=left.values[index],b=right.values[index];
    let status;
    if(a===null||b===null){
      status='missing';missing++;
      if(scope.required.has(id))requiredMissing=true;
    }else if((a-3)*(b-3)<0){
      status='opposed';opposed++;
    }else if(a===b||scope.alignment==='direction'&&Math.sign(a-3)===Math.sign(b-3)){
      status='matched';matched++;
    }else status='different';
    return {id,a,b,status};
  });
  const overlap=items.length-missing;
  // Keep the threshold exact. Only the displayed percentage may be rounded.
  let reason=null;
  if(requiredMissing)reason='required';
  else if(scope.mode==='exclusive'&&missing)reason='coverage';
  else if(overlap<scope.minimum)reason='overlap';
  else if(scope.mode==='inclusive'&&opposed)reason='opposed';
  else if(matched*100<scope.threshold*overlap)reason='threshold';
  return {a:left.id,b:right.id,matched,overlap,missing,opposed,
    percent:overlap?100*matched/overlap:null,qualifies:reason===null,reason,items};
}

// Bron–Kerbosch with a pivot. Every qualifying pair is an edge. Emit a
// group only when it cannot be extended, including by a person visited on
// another branch. Stop at a deterministic budget even for adversarial graphs.
function maximalGroups(neighbors,pairs){
  const groups=[];
  let visits=0,partial=false;
  function visit(members,candidates,excluded){
    if(++visits>maxVisits){partial=true;return;}
    if(!candidates.size){
      if(excluded.size||members.length<2)return;
      if(groups.length===maxGroups){partial=true;return;}
      const ids=members.slice().sort(),included=new Set(ids);
      const inside=pairs.filter(p=>included.has(p.a)&&included.has(p.b));
      // On a tie show the least evidence for that alignment.
      const weakest=inside.reduce((a,b)=>a.percent<b.percent||a.percent===b.percent&&a.overlap<=b.overlap?a:b);
      groups.push({ids,pairs:inside,weakest});
      return;
    }
    let pivot,best=-1;
    for(const id of [...candidates,...excluded]){
      const adjacent=neighbors.get(id);
      let degree=0;
      for(const candidate of candidates)if(adjacent.has(candidate))degree++;
      if(degree>best){pivot=adjacent;best=degree;}
    }
    for(const id of candidates){
      if(pivot.has(id))continue;
      const adjacent=neighbors.get(id);
      const intersect=set=>new Set([...set].filter(v=>adjacent.has(v)));
      visit([...members,id],intersect(candidates),intersect(excluded));
      if(partial)return;
      candidates.delete(id);
      excluded.add(id);
    }
  }
  visit([],new Set(neighbors.keys()),new Set());
  groups.sort((a,b)=>b.ids.length-a.ids.length);
  return {groups,partial};
}

export function findConsensus(people,options){
  const scope=normalizeScope(options||{});
  const selected=selectedRatings(people,scope.items);
  const neighbors=new Map(selected.map(p=>[p.id,new Set()]));
  const pairs=[];
  for(let i=0;i<selected.length;i++){
    for(let j=i+1;j<selected.length;j++){
      const pair=compareRatings(selected[i],selected[j],scope);
      pairs.push(pair);
      if(pair.qualifies){
        neighbors.get(pair.a).add(pair.b);
        neighbors.get(pair.b).add(pair.a);
      }
    }
  }
  return {pairs,...maximalGroups(neighbors,pairs)};
}
