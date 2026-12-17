// Session-only questionnaire study. No definitions or results enter an account.
import {PILOT_ITEMS,PILOT_VERSION} from '../../dist/questionnaire-model.mjs';

export const frames=Object.freeze({
  status:'Status Quo',action:'Transformative Action',goal:'Goal State',philosophy:'Philosophy'
});
export const directions=Object.freeze({
  none:'Map only',left:'Economic left',right:'Economic right',up:'Social authoritarian',down:'Social libertarian'
});

// Only snapshots issued here can be scored. Keep the key counter even through
// a map-only revision, which has no public key of its own.
const revisions=new WeakMap();
function snapshot(definition,revision=0,keyRevision=0){
  const items=Object.freeze(definition.items.map(item=>Object.freeze(item)));
  const form=Object.freeze({...definition,items});
  revisions.set(form,{revision,keyRevision});
  return form;
}

// The pilot stores its six directions inside scoreQuestionnaire. The study
// exposes them to authors and checks all rating combinations against that API.
const pilotDirections={4:'left',5:'up',6:'down',9:'right',10:'down',11:'left'};
const pilotItems=PILOT_ITEMS.map(({id,frame,statement})=>({id,frame,statement,direction:pilotDirections[id]||'none'}));
export const catalog=Object.freeze([
  snapshot({
    id:'short',version:'us-core-v1',title:'U.S. essentials',key:'us-compass-v1',
    description:'Start with the 12 core statements from the U.S. questionnaire.',
    items:pilotItems.filter((_,index)=>PILOT_ITEMS[index].core)
  }),
  snapshot({
    id:'full',version:PILOT_VERSION,title:'U.S. worldview',key:'us-compass-v1',
    description:'Explore all 30 statements, including 18 more ways to describe your views.',
    items:pilotItems
  }),
  snapshot({
    id:'local',version:'local-v1',title:'Local participation',key:null,
    description:'Consider whose voices shape decisions in your community.',
    items:[
      {id:1,frame:'status',statement:'I can find out about local decisions before they are made.',direction:'none'},
      {id:2,frame:'action',statement:'Our local council should accept written comments from people who cannot attend meetings.',direction:'none'},
      {id:3,frame:'goal',statement:'Everyone in my neighborhood has a say in how we use public spaces.',direction:'none'},
      {id:4,frame:'philosophy',statement:'People most affected by a decision deserve the strongest voice in it.',direction:'none'}
    ]
  })
]);

function text(value,limit,label){
  if(typeof value!=='string'||!value.trim()||value.trim().length>limit)
    throw Error('Enter '+label+' between 1 and '+limit+' characters.');
  return value.trim();
}
function axis(direction){
  if(direction==='none')return null;
  return direction==='left'||direction==='right'?'x':'y';
}
function checkedItems(input){
  if(!Array.isArray(input)||input.length<1||input.length>30)throw Error('Include between 1 and 30 statements.');
  const ids=new Set(),seen=new Set();
  return Array.from(input,(item,index)=>{
    const {id,frame,direction}=item||{};
    if(!Number.isSafeInteger(id)||id<1||ids.has(id))throw Error('Each statement needs its own positive number.');
    ids.add(id);
    if(typeof frame!=='string'||!Object.hasOwn(frames,frame))throw Error('Choose a frame for statement '+(index+1)+'.');
    if(typeof direction!=='string'||!Object.hasOwn(directions,direction))throw Error('Choose how to score statement '+(index+1)+'.');
    const statement=text(item.statement,500,'statement '+(index+1));
    const key=frame+' '+statement.replace(/\s+/g,' ').toLowerCase();
    if(seen.has(key))throw Error('Statement '+(index+1)+' repeats a statement in '+frames[frame]+'.');
    seen.add(key);
    return {id,frame,statement,direction};
  });
}

export function createRevision(draft,previous=null){
  const prior=previous===null?{revision:0,keyRevision:0}:revisions.get(previous);
  if(!prior||(previous!==null&&previous.id!=='custom'))throw Error('Choose an earlier custom version from this session.');
  const title=text(draft?.title,90,'a title');
  const items=checkedItems(draft.items);
  const scored=items.some(item=>item.direction!=='none');
  if(scored&&['x','y'].some(a=>items.filter(item=>axis(item.direction)===a).length<2))
    throw Error('Choose at least two economic and two social statements for a Compass, or set every statement to Map only.');

  // Only compare normalized items. Changing a title alone keeps the scoring key.
  const sameItems=previous!==null&&JSON.stringify(previous.items)===JSON.stringify(items);
  const revision=prior.revision+1,keyRevision=prior.keyRevision+Number(scored&&!sameItems);
  return snapshot({
    id:'custom',version:'custom-v'+revision,title,items,
    description:'Try your own statements and review the map they create.',
    key:scored?'custom-compass-v'+keyRevision:null
  },revision,keyRevision);
}

function record(value){
  return value!==null&&typeof value==='object'&&[null,Object.prototype].includes(Object.getPrototypeOf(value));
}

export function evaluate(form,answers){
  if(!revisions.has(form))throw Error('Choose a questionnaire version from this session.');
  if(!record(answers))throw Error('Check the questionnaire answers.');
  const ids=new Set(form.items.map(item=>String(item.id)));
  if(Object.keys(answers).some(key=>!ids.has(key)))throw Error('Choose a statement in this questionnaire.');

  const nodes=[],contributions=[];
  for(const {id,frame,statement,direction} of form.items){
    const answer=Object.hasOwn(answers,id)?answers[id]:{};
    if(!record(answer)||Object.keys(answer).some(key=>key!=='rating'&&key!=='note'))
      throw Error('Enter a rating or note for statement '+id+'.');
    const {rating=null,note=''}=answer;
    if(rating!==null&&(!Number.isInteger(rating)||rating<1||rating>5))
      throw Error('Choose a rating from 1 to 5 or leave it blank.');
    if(typeof note!=='string'||note.length>10000)throw Error('Use up to 10,000 characters per note.');
    if(rating!==null||note.trim())nodes.push(Object.freeze({id,frame,statement,rating,note}));
    if(direction==='none')continue;
    const reverse=direction==='left'||direction==='down';
    const value=rating===null?null:5*(reverse?3-rating:rating-3);
    contributions.push(Object.freeze({id,axis:axis(direction),value}));
  }
  function mean(a){
    const rated=contributions.filter(c=>c.axis===a&&c.value!==null);
    const count=rated.length;
    return {count,value:count<2?null:rated.reduce((sum,c)=>sum+c.value,0)/count};
  }
  let score=null;
  if(form.key!==null){
    const x=mean('x'),y=mean('y');
    score=Object.freeze({x:x.value,y:y.value,xCount:x.count,yCount:y.count,plottable:x.value!==null&&y.value!==null});
  }
  return Object.freeze({version:form.version,key:form.key,nodes:Object.freeze(nodes),score,contributions:Object.freeze(contributions)});
}
