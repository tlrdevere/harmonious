import {PILOT_VERSION,LOCAL_VERSION,findQuestionnaire} from './questionnaire-catalog.mjs';
import {questionnaireAnswers,scoreQuestionnaire,questionnaireRatingLabel} from './questionnaire-model.mjs';
import {compassPlot} from './compass-ui.mjs';

// These fictional responses are fixed. A visitor's choices never alter another
// person's answers, and a new version must supply its own examples.
const examples={
  [PILOT_VERSION]:[
    ['Maya',[2,5,2,2,1,5,5,3,1,5,4,3,5,4,5,2,4,4,4,5,4,5,1,2,3,5,5,2,4,5]],
    ['Ellis',[4,3,4,5,3,4,2,5,3,2,3,5,3,5,4,1,5,5,2,3,5,2,5,4,5,3,2,5,5,3]],
    ['Robin',[3,2,5,1,5,2,3,2,5,3,1,2,1,2,2,5,2,1,3,2,2,3,2,5,2,2,3,4,2,2]]
  ],
  [LOCAL_VERSION]:[['Maya',[2,5,3,5]],['Ellis',[5,3,5,2]],['Robin',[3,2,1,4]]]
};
const questions={
  [PILOT_VERSION]:[
    'What happens when someone turns down a last-minute shift where you live?',
    'What would a fair shift policy guarantee to a worker?',
    'How would you tell whether a full-time worker can get the care they need?',
    'How would you weigh free fares against running buses more often?',
    'What limits would you put on how police use license plate records?',
    'When should the government be able to limit a private choice between adults?',
    'What decision by Congress helped shape your view of donor influence?',
    'When would you want a representative to vote against the majority in their district?',
    'Who should be able to decide how much a utility charges for electricity?',
    'When, if ever, should a peaceful sidewalk protest need a permit?',
    'How would you decide which households qualify for financial support?',
    'When have you seen people help someone with little in common with them?',
    'How often should the minimum wage change, and what should guide that decision?',
    'When two people contribute equally, what might justify a difference in pay?',
    'Which living costs should a full-time wage cover?',
    'How should a clinic decide who gets the next available appointment?',
    'How should a school district divide funding among students with different needs?',
    'What would persuade a driver in your area to take the bus instead?',
    'How could we test whether the cost of a defense affects trial outcomes?',
    'What would a fair sentence for a first property offense accomplish?',
    'When does keeping a record of public movements infringe on privacy?',
    'Which parts of a city budget would you put to a public vote?',
    'What would you expect to change if casting a ballot were mandatory?',
    'How have residents had a say in your local budget?',
    'How would you compare local air quality today with five years ago?',
    'How should the cost of cleaning up pollution be divided?',
    'What trade-offs matter to you when considering nuclear power?',
    'Which foreign policy decision illustrates the influence of U.S. allies?',
    'When should an offer of refuge become permanent?',
    'What might make an offer to mediate a dispute helpful or harmful?'
  ],
  [LOCAL_VERSION]:[
    'How do you hear about local decisions before a vote?',
    'How should the council weigh a written comment alongside one made in person?',
    'How would you know whether everyone had a say in the design of a park?',
    'How should we decide who is most affected by a local decision?'
  ]
};
const frames={status:'What’s true today',goal:'A future to aim for',action:'A proposed change',philosophy:'An underlying belief'};

function el(tag,text='',className=''){
  const element=document.createElement(tag);
  element.textContent=text;
  if(className)element.className=className;
  return element;
}

function eligible(map,other){
  return other?.ownerId&&other.ownerId!==map.ownerId&&other.id!==map.id&&
    other.visibility==='shared'&&!other.unavailable&&!other.deletedAt&&
    other.questionnaire?.version===map.questionnaire.version&&other.questionnaire.status==='submitted';
}

function compare(person,definition,own,important){
  let best=null;
  for(const item of definition.items){
    const mine=own[item.id]?.rating,theirs=person.answers[item.id]?.rating;
    if(mine==null||theirs==null||mine===theirs)continue;
    // A neutral answer differs from agreement but isn't an opposing view.
    const marked=important.has(item.id),opposed=(mine-3)*(theirs-3)<0;
    const rank=Number(marked)*2+Number(opposed),gap=Math.abs(mine-theirs);
    if(!best||rank>best.rank||rank===best.rank&&gap>best.gap)
      best={item,mine,theirs,rank,gap,marked};
  }
  return best;
}

// Compare people, not display names. Within each priority group sample
// nearby, middle and distant points. A missing position is never the origin.
function suggestions(people){
  const owners=new Map();
  for(const person of people){
    const {difference:d,owner}=person,previous=owners.get(owner)?.difference;
    if(d&&(!previous||d.rank>previous.rank||d.rank===previous.rank&&d.gap>previous.gap))owners.set(owner,person);
  }
  const choices=[];
  for(const rank of [3,2,1,0]){
    const group=[...owners.values()].filter(p=>p.difference.rank===rank);
    const plotted=group.filter(p=>p.distance!=null).sort((a,b)=>a.distance-b.distance);
    const slots=Math.min(plotted.length,3-choices.length);
    for(let i=0;i<slots;i++)choices.push(plotted[Math.round((plotted.length-1)*i/Math.max(1,slots-1))]);
    choices.push(...group.filter(p=>p.distance==null).slice(0,3-choices.length));
    if(choices.length===3)break;
  }
  return choices;
}

function coordinates({x,y}){
  return 'Economic '+Number(x.toFixed(1))+' · Social '+Number(y.toFixed(1));
}

function plotPeople(section,people,choices,definition){
  const plotted=people.filter(person=>person.score.plottable);
  if(!plotted.length)return;
  const points=[],groups=new Map();
  for(const person of plotted){
    const {x,y}=person.score,key=x+','+y;
    const label=person.map?.name?person.name+' · '+person.map.name:person.name;
    points.push({x,y,label,version:definition.version,keyVersion:definition.scoring.version});
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(person);
  }
  // The shared plot keeps coincident points together in first-seen order.
  const chart=compassPlot(points),marks=chart.querySelectorAll('.compass-point');
  for(const [index,group] of [...groups.values()].entries()){
    const mark=marks[index],person=group.find(p=>p.self)||group.find(p=>choices.includes(p));
    if(person?.self)mark.classList.add('thinking-self');
    if(person){
      mark.dataset.color=person.color;
      if(group.length===1)mark.textContent=person.initial;
    }else mark.classList.add('thinking-other');
    if(group.length>1){
      mark.title=group.map(p=>p.name).join(', ')+' · '+coordinates(group[0].score);
      mark.setAttribute('aria-label',mark.title);
    }
    for(const member of group)member.mark=mark;
  }
  section.append(chart);
  if(plotted.some(p=>!p.self&&!choices.includes(p))||groups.size<plotted.length){
    const details=el('details','','thinking-positions'),list=el('ul');
    details.append(el('summary','All plotted maps ('+plotted.length+')'),list);
    for(const [i,person] of plotted.entries()){
      const row=el('li');row.append(el('strong',points[i].label),el('span',coordinates(person.score)));list.append(row);
    }
    return details;
  }
}

function contrast(person,definition,onOpen){
  const {item,mine,theirs,marked}=person.difference;
  const card=el('article','','thinking-contrast');
  const heading=el('div',item.topic+' · '+frames[item.frame],'thinking-topic');
  if(marked)heading.append(el('strong','Important to you'));
  const labels=el('dl');
  for(const [name,rating] of [['You',mine],[person.name,theirs]]){
    const pair=el('div');
    pair.append(el('dt',name),el('dd',questionnaireRatingLabel(rating,definition.version)));
    labels.append(pair);
  }
  const question=questions[definition.version]?.[item.id-1]||'What led you to your answer on this question?';
  card.append(heading,el('h4',item.statement),labels,
    el('p','A question to ask','thinking-ask'),el('p',question,'thinking-prompt'));
  if(person.map&&onOpen){
    const map=person.map;
    const node=(item.frame==='philosophy'?map.philosophyNodes:map.nodes).find(n=>n.questionnaireItem===item.id);
    if(node){
      const open=el('button','Open this idea','thinking-open');
      open.type='button';
      open.onclick=()=>onOpen(map,node);
      card.append(open);
    }
  }
  return card;
}

// null means a guest. An empty member projection must stay empty.
// The caller checks current access again before navigating to any node.
export function peopleToThinkWith({map,maps,nameFor,important=new Set(),onOpen}){
  const section=el('section','','people-to-think-with');
  const definition=findQuestionnaire(map?.questionnaire?.version);
  if(!definition||map.questionnaire.status!=='submitted'||map.unavailable||map.deletedAt)return section;
  const {version}=definition,guest=maps===null,own=questionnaireAnswers(map);
  const self={self:true,name:'You',initial:'You',color:'you',score:scoreQuestionnaire(own,version)};
  const people=guest?(examples[version]||[]).map(([name,ratings])=>({
    owner:name,name,answers:Object.fromEntries(ratings.map((rating,index)=>[index+1,{rating}]))
  })):(maps||[]).filter(other=>eligible(map,other)).map(other=>({
    owner:other.ownerId,map:other,name:nameFor(other)||'Member',answers:questionnaireAnswers(other)
  }));
  for(const person of people){
    person.score=scoreQuestionnaire(person.answers,version);
    person.difference=compare(person,definition,own,important);
    if(person.score.plottable&&self.score.plottable)
      person.distance=Math.hypot(person.score.x-self.score.x,person.score.y-self.score.y);
  }
  const choices=suggestions(people);
  choices.forEach((person,i)=>{
    person.initial=Array.from(person.name.trim())[0]?.toUpperCase()||'·';
    person.color=['clay','iris','blue'][i];
  });
  section.append(el('h3','People to think with'));
  const lead=guest?'These people and their maps are fictional examples.':'These suggestions use shared maps you can read.';
  const rated=Object.values(own).some(answer=>answer.rating!=null);
  const help=choices.length?'Choose a name to compare one answer.':!rated?'Rate a statement to compare your answer.':'You haven’t rated any of the same statements differently yet.';
  section.append(el('p',people.length?lead+' '+help:'No other maps from this questionnaire are available yet.','thinking-intro'));
  if(definition.scoring&&!self.score.plottable&&people.some(p=>p.score.plottable))
    section.append(el('p','Only the other maps are plotted. Your map needs more ratings.','thinking-intro'));
  const overview=el('div','','thinking-overview'),list=el('div','','thinking-list');
  section.append(overview);
  const positions=plotPeople(overview,[self,...people],choices,definition);
  if(choices.length)overview.append(list);
  if(positions)overview.append(positions);
  if(!choices.length)return section;
  const panel=el('div');panel.setAttribute('aria-live','polite');section.append(panel);
  const selected=person=>{
    choices.forEach(p=>{
      p.button.setAttribute('aria-pressed',String(p===person));
      p.mark?.classList.remove('thinking-selected');
    });
    person.mark?.classList.add('thinking-selected');
    panel.replaceChildren(contrast(person,definition,onOpen));
  };
  for(const person of [self,...choices]){
    if(person.self&&!self.score.plottable)continue;
    const row=el(person.self?'div':'button','','thinking-choice'+(person.self?'-self':''));
    const badge=el('span',person.initial,'thinking-initial');badge.setAttribute('aria-hidden','true');
    const text=el('span');
    row.dataset.color=person.color;
    text.append(el('strong',person.self?'Your map':person.name));
    if(person.map&&choices.some(other=>other!==person&&other.name===person.name))text.append(el('small',person.map.name));
    text.append(el('small',person.score.plottable?coordinates(person.score):person.difference.item.topic));
    row.append(badge,text);
    if(!person.self){
      row.type='button';person.button=row;row.onclick=()=>selected(person);
    }
    list.append(row);
  }
  selected(choices[0]);
  return section;
}
