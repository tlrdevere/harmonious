import assert from 'node:assert/strict';
import {PILOT_ITEMS,PILOT_VERSION,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';
import {catalog,createRevision,directions,evaluate,frames} from '../scripts/questionnaire-study/model.mjs';

const [short,full,local]=catalog;
assert.deepEqual(catalog.map(form=>[form.id,form.items.length]),[['short',12],['full',30],['local',4]]);
assert.equal(full.version,PILOT_VERSION);
assert.notEqual(short.version,full.version);
assert(short.key&&short.key===full.key);
assert.equal(local.key,null);
assert.deepEqual(new Set(local.items.map(item=>item.frame)),new Set(Object.keys(frames)));
for(const form of catalog){
  assert(Object.isFrozen(form)&&Object.isFrozen(form.items));
  for(const item of form.items){
    assert(Object.isFrozen(item));
    assert(Object.hasOwn(directions,item.direction)&&Object.hasOwn(frames,item.frame));
  }
}
assert(Object.isFrozen(catalog)&&Object.isFrozen(frames)&&Object.isFrozen(directions));
const wording=({id,frame,statement})=>({id,frame,statement});
assert.deepEqual(full.items.map(wording),PILOT_ITEMS.map(wording));
assert.deepEqual(short.items.map(wording),PILOT_ITEMS.filter(item=>item.core).map(wording));

// Compare the independently explained per-item effects with the real pilot
// for every combination of five ratings and a skip on each of its six items.
const scoredIds=[4,5,6,9,10,11];
for(const form of [short,full]){
  assert.deepEqual(evaluate(form,{}).contributions.map(c=>c.id),scoredIds);
}
for(let pattern=0;pattern<6**scoredIds.length;pattern++){
  const answers={};
  let code=pattern;
  for(const id of scoredIds){
    const rating=code%6;
    if(rating)answers[id]={rating};
    code=Math.floor(code/6);
  }
  const expected=scoreQuestionnaire(answers);
  assert.deepEqual(evaluate(short,answers).score,expected);
  assert.deepEqual(evaluate(full,answers).score,expected);
}

const responses={1:{rating:2},2:{note:'Goals differ from today.'},3:{note:'  '},4:{note:'Unsure.'},
  5:{rating:5},6:{rating:1},9:{rating:3},10:{rating:null}};
const partial=evaluate(short,responses);
assert.deepEqual(partial.nodes.map(n=>n.id),[1,2,4,5,6,9]);
assert.equal(partial.nodes[0].statement,partial.nodes[1].statement);
assert.deepEqual(partial.nodes.slice(0,2).map(n=>n.frame),['status','goal']);
assert.equal(partial.nodes[1].rating,null);
assert.equal(partial.nodes[1].note,responses[2].note);
assert.deepEqual(partial.contributions.map(c=>c.value),[null,10,10,0,null,null]);
assert.deepEqual(partial.score,{x:null,y:10,xCount:1,yCount:2,plottable:false});
responses[4].rating=5;
const corrected=evaluate(short,responses);
assert.deepEqual(corrected.score,{x:-5,y:10,xCount:2,yCount:2,plottable:true});
assert.equal(partial.score.x,null);
assert.equal(partial.nodes.find(n=>n.id===4).rating,null);
assert.notEqual(corrected.nodes.find(n=>n.id===4),responses[4]);
assert.deepEqual(evaluate(full,{...responses,13:{rating:5}}).score,corrected.score);
assert.throws(()=>evaluate(short,{...responses,13:{rating:5}}));
const mapOnly=evaluate(local,{1:{rating:5},4:{note:'Our principles'}});
assert.equal(mapOnly.score,null);
assert.equal(mapOnly.key,null);
assert.deepEqual(mapOnly.contributions,[]);
assert.deepEqual(mapOnly.nodes.map(n=>n.frame),['status','philosophy']);
for(const value of [partial,partial.score,partial.nodes,...partial.nodes,partial.contributions,...partial.contributions])
  assert(Object.isFrozen(value));

// Authoring is a sequence of snapshots. Editing the source draft, changing
// the scoring direction, or removing a key must leave older results intact.
const draft=structuredClone(short);
draft.title='  Local priorities  ';
draft.items[0].statement='  A new statement.  ';
const v1=createRevision(draft);
assert.equal(v1.version,'custom-v1');
assert.equal(v1.title,'Local priorities');
assert.equal(v1.items[0].statement,'A new statement.');
assert.notEqual(v1.key,short.key);
assert.deepEqual(evaluate(v1,responses).score,corrected.score);
draft.title='Revised title';
const v2=createRevision(draft,v1);
assert.equal(v2.version,'custom-v2');
assert.equal(v2.key,v1.key);
draft.items[3].direction='right';
const v3=createRevision(draft,v2);
assert.notEqual(v3.key,v2.key);
assert.equal(evaluate(v3,responses).score.x,5);
assert.equal(evaluate(v1,responses).score.x,-5);
assert.equal(v1.items[3].direction,'left');
assert.throws(()=>{v1.items[3].direction='right';},TypeError);
draft.items[3].statement='A differently worded question.';
const v4=createRevision(draft,v3);
assert.notEqual(v4.key,v3.key);
const v5=createRevision(local,v4);
assert.equal(v5.key,null);
const v6=createRevision(draft,v5);
assert.equal(v6.version,'custom-v6');
assert.equal(new Set([v1.key,v3.key,v4.key,v5.key,v6.key]).size,5);
assert.deepEqual(evaluate(v1,responses).score,corrected.score);

// The author may reuse a statement in a different frame. Require distinct
// items in one frame and a usable minimum of two rated items on each axis.
const first=local.items[0];
const one=items=>createRevision({title:'Draft',items});
assert.equal(one([first]).key,null);
assert.equal(createRevision(full).items.length,30);
assert.equal(one([{...first,statement:'a'.repeat(500)}]).items[0].statement.length,500);
assert.equal(createRevision({...local,title:'t'.repeat(90)}).title.length,90);
assert.equal(one(short.items.filter(i=>[4,5,6,9].includes(i.id))).items.length,4);
// After the author deletes and adds statements, stable IDs can lie beyond
// the pilot range. A version must use its own key, including its own counts.
const independent=one(['right','right','left','left','up','down'].map((direction,i)=>({
  id:41+i,frame:'goal',statement:'Fictional priority '+i,direction
})));
const agree=Object.fromEntries(independent.items.map(({id})=>[id,{rating:5}]));
assert.deepEqual(evaluate(independent,agree).score,{x:0,y:0,xCount:4,yCount:2,plottable:true});
assert.throws(()=>evaluate(independent,responses));
assert.throws(()=>one(short.items.filter(i=>[4,5,6].includes(i.id))),/two economic/);
assert.throws(()=>one(short.items.filter(i=>[4,5,9].includes(i.id))),/two social/);
assert.throws(()=>one([first,{...first,id:2,statement:first.statement.toUpperCase().replaceAll(' ','  ')}]),/repeats/);
for(const items of [[],null,new Array(2),new Array(31),[first,first]])assert.throws(()=>one(items));
for(const title of [1,undefined,' ','a'.repeat(91)])assert.throws(()=>createRevision({title,items:[first]}));
for(const change of [{id:0},{id:-1},{id:1.5},{id:'1'},{id:2**53},{statement:''},{statement:'a'.repeat(501)},
  {frame:'other'},{frame:'constructor'},{direction:null},{direction:'__proto__'},{direction:['left']}])
  assert.throws(()=>one([{...first,...change}]));

// A matching title or a plausible key in an untrusted object grants nothing.
for(const form of [null,{},structuredClone(full),{...full,version:'future'},{...v1,key:null},{...v1,key:'unknown'}]){
  assert.throws(()=>evaluate(form,{}),/version/);
  if(form!==null)assert.throws(()=>createRevision(draft,form));
}
for(const answers of [null,[],new Map(),{'01':{rating:5}},{1:null},{1:[]},{1:{feedback:'no'}},{1:{note:1}},
  {1:{note:'a'.repeat(10001)}},...['2',false,0,6,2.5,NaN].map(rating=>({1:{rating}}))])
  assert.throws(()=>evaluate(full,answers));
console.log('Questionnaire study passed for all 46,656 pilot rating patterns, map-only answers, corrections and immutable revisions.');
