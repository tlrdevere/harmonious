/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
For previously released MIT material, see LICENSES/MIT.txt.
*/
import {PILOT_VERSION,LOCAL_VERSION,findQuestionnaire,questionnaireTitle} from './questionnaire-catalog.mjs';
import {questionnaireAnswers,scoreQuestionnaire,questionnaireRatingLabel} from './questionnaire-model.mjs';
import {compassPlot} from './compass-ui.mjs';
import {libraryMapOrder} from './library-summary.mjs';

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

function contrast(person,definition,onOpen,feed=false){
  const {item,mine,theirs,marked}=person.difference;
  const card=el('article','','thinking-contrast');
  const heading=el('div',item.topic+' · '+frames[item.frame],'thinking-topic');
  if(marked)heading.append(el('strong',feed?'Priority issue':'Important to you'));
  if(feed){
    const header=el('div','','thinking-byline');
    header.dataset.color=person.color;
    const badge=el('span',person.initial,'thinking-initial');
    badge.setAttribute('aria-hidden','true');
    const names=el('div');
    names.append(el('h3',person.name),el('small',person.map.name));
    header.append(badge,names);
    card.append(header);
  }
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
      const open=el('button',feed?'View '+person.name+'’s idea':'Open this idea','thinking-open');
      open.type='button';
      open.onclick=()=>onOpen(map,node);
      card.append(open);
    }
  }
  return card;
}

// null means a guest. An empty member projection must stay empty.
// The caller checks current access again before navigating to any node.
function compareAnswers({map,maps,nameFor,important=new Set()},definition){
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
  return {self,people,choices,guest,rated:Object.values(own).some(answer=>answer.rating!=null)};
}

export function peopleToThinkWith(options){
  const {map,onOpen}=options;
  const section=el('section','','people-to-think-with');
  const definition=findQuestionnaire(map?.questionnaire?.version);
  if(!definition||map.questionnaire.status!=='submitted'||map.unavailable||map.deletedAt)return section;
  const {self,people,choices,guest,rated}=compareAnswers(options,definition);
  section.append(el('h3','People to think with'));
  const lead=guest?'These people and their maps are fictional examples.':'These suggestions use shared maps you can read.';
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

// A fresh, read-only view of the same matches shown after submission. Neither
// the selected map nor the suggestions are written to the account or browser.
export class PeopleFeed{
  constructor(questionnaire){
    this.q=questionnaire;
    this.c=questionnaire.c;
    this.trigger=el('button','People to think with');
    this.trigger.id='library-people';this.trigger.type='button';
    this.trigger.dataset.returnKey='people';
    this.trigger.setAttribute('aria-haspopup','dialog');
    this.trigger.onclick=()=>this.open();
    this.dialog=el('dialog','','questionnaire-dialog');
    this.dialog.id='people-feed';this.dialog.setAttribute('aria-labelledby','people-feed-title');
    this.dialog.oncancel=event=>{event.preventDefault();this.close();};
    document.body.append(this.dialog);
    window.addEventListener('pagehide',()=>this.close());
    document.addEventListener('visibilitychange',()=>{
      if(!this.session)return;
      if(document.hidden){
        // Invalidate an in-flight click, including one that has already
        // fetched a shared idea. Only a new foreground read can reopen it.
        const {actor,mapId}=this.session;
        this.session={actor,mapId};
        this.cards.replaceChildren();
      }else this.check();
    });
  }
  actor(){
    const c=this.c,a=c.account;
    return c.ready&&c.mode==='library'&&c.library.section==='maps'&&!c.library.browsing&&
      !c.guest&&this.q.canSuggest()&&!a.spaces?.leaving&&!a.blocked&&a.actor.id;
  }
  usable(map){
    return map.mapType==='personal'&&map.questionnaire?.status==='submitted'&&findQuestionnaire(map.questionnaire.version);
  }
  open(mapId=this.c.activeMapId){
    const actor=this.actor();
    if(!actor||this.session)return;
    this.session={actor,mapId};
    const header=el('div','','questionnaire-header'),close=el('button','Close');
    close.type='button';close.onclick=()=>this.close();
    this.title=el('h2','People to think with');this.title.id='people-feed-title';this.title.tabIndex=-1;
    header.append(this.title,close);
    const body=el('div','','questionnaire-content'),tools=el('div','','thinking-tools');
    this.select=el('select');this.select.id='people-feed-map';
    const label=el('label','Your map');label.htmlFor=this.select.id;
    this.select.onchange=()=>{this.session.mapId=this.select.value;this.check();};
    this.reload=el('button','Refresh');this.reload.type='button';this.reload.onclick=()=>this.check();
    tools.append(label,this.select,this.reload);
    this.notice=el('p','','thinking-intro');this.notice.setAttribute('role','status');
    this.cards=el('div','','people-to-think-with');
    body.append(tools,this.notice,this.cards);
    this.dialog.replaceChildren(header,body);
    this.dialog.showModal();this.title.focus();
    this.check();
  }
  close(){
    if(!this.session)return;
    this.session=null;this.dialog.close();this.dialog.replaceChildren();
    this.title=this.select=this.reload=this.notice=this.cards=null;
    this.trigger.focus({preventScroll:true});
  }
  async check(openIdea){
    const s=this.session,a=this.c.account;
    if(!s||s.busy||document.hidden)return;
    if(s.actor!==this.actor())return this.close();
    s.busy=true;
    const focus=document.activeElement;
    this.notice.textContent='Checking shared maps…';
    this.cards.replaceChildren();
    this.reload.disabled=this.select.disabled=true;
    // Allow a concurrent poll to finish, then read again as of this click.
    // Never trigger an autosave or commit an unfinished edit from this view.
    if(a.refreshRequest)await a.refreshRequest.catch(()=>{});
    if(this.session!==s)return;
    const ok=s.actor===this.actor()&&await a.refresh();
    if(this.session!==s)return;
    if(!ok||s.actor!==this.actor()){
      this.close();this.c.message('Could not check shared maps. Finish any pending edits and try again.');return;
    }
    if(openIdea){this.close();openIdea();return;}
    this.reload.disabled=this.select.disabled=false;
    s.busy=false;
    this.sync(true);
    if(this.session===s&&(focus===this.select||focus===this.reload)&&document.activeElement===document.body)focus.focus();
  }
  // Reconcile cards on the ordinary account poll as well. Leave focus and
  // reading position alone when no matching map or display name changed.
  sync(force=false){
    const s=this.session;
    if(!s)return;
    if(s.actor!==this.actor())return this.close();
    if(s.busy||document.hidden)return;
    const maps=libraryMapOrder(this.c.library.ownedMaps().filter(map=>this.usable(map)));
    if(!maps.length)return this.close();
    const map=maps.find(m=>m.id===s.mapId)||maps[0],shared=this.q.relatedMaps(map);
    const key=JSON.stringify([maps.map(m=>[m.id,m.name,m.updatedAt]),this.q.suggestionSources([map,...shared])]);
    if(!force&&key===s.key)return;
    const focused=this.cards.contains(document.activeElement);
    s.key=key;s.mapId=map.id;
    const totals=new Map(),seen=new Map();
    for(const m of maps)totals.set(m.name,(totals.get(m.name)||0)+1);
    this.select.replaceChildren(...maps.map(m=>{
      if(totals.get(m.name)===1)return new Option(m.name,m.id);
      const number=(seen.get(m.name)||0)+1;
      seen.set(m.name,number);
      const title=questionnaireTitle(findQuestionnaire(m.questionnaire.version));
      return new Option(m.name+' ('+number+') · '+title+' · '+new Date(m.updatedAt).toLocaleDateString(),m.id);
    }));
    this.select.value=map.id;
    const definition=findQuestionnaire(map.questionnaire.version);
    const {choices,rated}=compareAnswers({map,maps:shared,nameFor:m=>this.c.library.name(m),
      important:this.q.important(map.id,definition.version)},definition);
    this.cards.replaceChildren();
    if(choices.length){
      this.notice.textContent=(this.c.account.community?'These are fictional members of '+this.c.account.community.name+'. ':'')+
        'You rated these statements differently. Opening a shared idea won’t send a message or share your map.';
      const visit=(other,node)=>this.check(()=>this.q.followSuggestion(map,other,node,{
        from:{...this.c.library.captureLocation(),feedMap:map.id}
      }));
      for(const person of choices)this.cards.append(contrast(person,definition,visit,true));
    }else{
      this.notice.textContent=!rated?'Rate a statement to see how someone else answered it.':
        !shared.length?'No one else has shared a map from this questionnaire with you yet. Check back after someone shares one.':
          'You haven’t rated any of the same statements differently yet. Try answering more questions or using another map.';
      const review=el('button','Review my answers');review.type='button';
      review.onclick=()=>{this.close();if(this.c.library.openMap(map.id))this.q.open(map.id);};
      this.cards.append(review);
    }
    if(focused)this.title.focus();
  }
}
