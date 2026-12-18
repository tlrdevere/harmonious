import assert from 'node:assert/strict';
import {findConsensus,CONSENSUS_MAX_PEOPLE} from '../dist/consensus-model.mjs';

const items=n=>Array.from({length:n},(_,i)=>i+1);
const voter=(id,...values)=>({id,ratings:Object.fromEntries(values.map((v,i)=>[i+1,v]))});
const pair=(a,b,options={})=>findConsensus([voter('a',...a),voter('b',...b)],{
  items:items(Math.max(a.length,b.length)),...options
}).pairs[0];
const one={items:[1]};
assert.deepEqual(findConsensus([],one),{groups:[],pairs:[],partial:false});
assert.equal(findConsensus([voter('one',3)],one).groups.length,0);
assert.equal(pair([3],[3]).percent,100);
assert.equal(pair([3],[]).percent,null);
assert.equal(pair([3],[null]).reason,'overlap');
assert.equal(pair([2],[1]).reason,'threshold');
assert.equal(pair([5],[4],{alignment:'direction'}).qualifies,true);
assert.equal(pair([3],[4],{alignment:'direction'}).reason,'threshold');
const sample=pair([2,3,4,null,null,1],[1,3,2,3,null,5]);
assert.deepEqual(sample.items.map(i=>i.status),['different','matched','opposed','missing','missing','opposed']);
assert.deepEqual(sample.items[3],{id:4,a:null,b:3,status:'missing'});
assert.deepEqual([sample.overlap,sample.missing,sample.matched,sample.opposed,sample.percent],[4,2,1,2,25]);
assert.equal(pair([3,4],[3]).qualifies,true);
assert.equal(pair([3,4],[3],{minimum:2}).reason,'overlap');
assert.equal(pair([3,4],[3],{required:[2]}).reason,'required');
assert.equal(pair([3,4],[3],{mode:'exclusive'}).reason,'coverage');
assert.equal(pair([3,4],[3,5],{mode:'exclusive'}).reason,'threshold');

const all=Array(10).fill(5),opposed=[1,...all.slice(1)],neutral=[3,...all.slice(1)];
assert.equal(pair(all,opposed,{threshold:90}).reason,'opposed');
assert.equal(pair(all,opposed,{threshold:90,mode:'exclusive'}).qualifies,true);
assert.equal(pair(all,neutral,{threshold:90,required:[1]}).qualifies,true);
assert.equal(pair(all,neutral,{threshold:100}).reason,'threshold');
const near=pair(Array(29).fill(5),[3,3,3,...Array(26).fill(5)],{threshold:90});
assert.equal(Math.round(near.percent),90);
assert.equal(near.qualifies,false);

// Averages hide a weak pair. All three would average over 90%, but
// the two outside voters agree on only 8 of 10. Both maximal pairs survive.
const people=[
  voter('a',3,...all.slice(1)),voter('b',...all),voter('c',5,3,...all.slice(2))
];
const scope={items:items(10),mode:'exclusive',threshold:90};
const result=findConsensus(people,scope);
assert.deepEqual(result.groups.map(g=>g.ids),[['a','b'],['b','c']]);
assert.deepEqual(result.groups.map(g=>g.weakest.percent),[90,90]);
assert.equal(result.partial,false);
assert.deepEqual(findConsensus(people.toReversed(),scope),result);
const triple=findConsensus([voter('a',...all),voter('b',...neutral),voter('c',...all.slice(0,7))],
  {items:items(10),minimum:7,threshold:90,alignment:'direction'});
assert.equal(triple.groups.length,2);
const tied=findConsensus([voter('a',5,5,5),voter('b',5,5),voter('c',5,5,5)],{items:items(3)});
assert.equal(tied.groups.length,1);
assert.equal(tied.groups[0].weakest.overlap,2);
assert.equal(tied.groups[0].pairs.length,3);

// No hidden personal metadata, unused ratings or non-rating signals can
// affect or enter the output. Ignore inherited answers as well.
const clean=[voter('a',2),voter('b',2)];
const extra=clean.map(p=>Object.freeze({...p,ratings:Object.freeze({...p.ratings,2:4}),notes:'hidden',
  discussions:[{interaction:{options:['accurate']}}],endorsements:[{id:'secret'}]}));
assert.deepEqual(findConsensus(Object.freeze(extra),one),findConsensus(clean,one));
assert.equal(findConsensus([clean[0],{id:'b',ratings:Object.create({1:2})}],one).pairs[0].reason,'overlap');
assert.throws(()=>findConsensus([clean[0],clean[0]],one),/one map per person/);
assert.throws(()=>findConsensus(clean.map((v,i)=>({...v,version:'version'+i})),one),/same questionnaire version/);
for(const rating of [0,-1,6,3.1,'3',{rating:4},false,NaN]){
  assert.throws(()=>findConsensus([voter('a',rating)],one),/rating/);
}
for(const options of [{},{items:[]},{items:[0]},{items:[1,1]},{items:items(31)},
  {...one,mode:'guess'},{...one,threshold:50},{...one,alignment:'adjacent'},
  {...one,required:[2]},{...one,required:[1,1]},{...one,minimum:2},{...one,minimum:0}]){
  assert.throws(()=>findConsensus(clean,options));
}

// Independently enumerate every subset for small populations. A subgroup
// must disappear if any outsider can join without breaking a pair.
function bruteForce(rows,o){
  const fits=(x,y)=>{
    let both=0,equal=0;
    for(const id of o.items){
      const a=x.ratings[id],b=y.ratings[id];
      if(!a||!b){
        if(o.mode==='exclusive'||o.required.includes(id))return false;
        continue;
      }
      both++;
      if(o.mode==='inclusive'&&(a<3&&b>3||a>3&&b<3))return false;
      if(a===b||o.alignment==='direction'&&(a<3&&b<3||a>3&&b>3))equal++;
    }
    return both>=o.minimum&&equal/both>=o.threshold/100;
  };
  const maximal=[];
  for(let mask=1;mask<2**rows.length;mask++){
    const group=rows.filter((_,i)=>mask&(1<<i));
    if(group.length<2||!group.every(a=>group.every(b=>a===b||fits(a,b))))continue;
    if(rows.some(a=>!group.includes(a)&&group.every(b=>fits(a,b))))continue;
    maximal.push(group.map(p=>p.id).sort().join(','));
  }
  return maximal.sort();
}
let seed=519;
const random=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(seed/2**32*n);};
for(let test=0;test<200;test++){
  const ids=items(1+random(12));
  const o={items:ids,mode:test%2?'exclusive':'inclusive',threshold:test&2?90:100,
    minimum:1+random(ids.length),alignment:test&4?'direction':'exact',required:random(3)?[]:[1]};
  const ratings=ids.map(()=>1+random(5));
  const rows=Array.from({length:2+random(7)},(_,i)=>voter('p'+i,...ratings.map(r=>random(4)?r:random(6)||null)));
  const actual=findConsensus(rows,o);
  assert.equal(actual.partial,false);
  assert.deepEqual(actual.groups.map(g=>g.ids.join(',')).sort(),bruteForce(rows,o));
}

// Everyone agrees on one statement. For every remaining question just two
// respondents directly oppose each other. This generates 2^20 maximal
// groups of 20, so the pilot must stop well before enumerating all of them.
const many=Array.from({length:CONSENSUS_MAX_PEOPLE},(_,i)=>({
  id:'p'+i,ratings:{1:3,[2+Math.floor(i/2)]:i%2?1:5}
}));
const capped=findConsensus(many,{items:items(21)});
assert.equal(capped.partial,true);
assert.equal(capped.groups.length,100);
assert.equal(new Set(capped.groups.map(g=>g.ids.join(','))).size,100);
for(const g of capped.groups){
  assert.equal(g.ids.length,20);
  assert.equal(g.pairs.length,190);
  assert(g.pairs.every(p=>p.qualifies));
}
assert.deepEqual(findConsensus(many.toReversed(),{items:items(21)}).groups.map(g=>g.ids),capped.groups.map(g=>g.ids));
assert.throws(()=>findConsensus([...many,voter('too-many',3)],one),/up to 40/);
const complete=findConsensus(many,one);
assert.equal(complete.partial,false);
assert.equal(complete.groups.length,1);
assert.equal(complete.groups[0].pairs.length,780);
console.log('Consensus passed for exact ratings, direction, missing and required statements, every-pair thresholds, 200 exhaustive subset comparisons and bounded maximal group discovery.');
