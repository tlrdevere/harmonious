import {PILOT_VERSION,questionnaireDefinition,findQuestionnaire,questionnaireTitle} from './questionnaire-catalog.mjs';
import {questionnaireAnswers,questionnaireRatingLabel,explainQuestionnaireScore} from './questionnaire-model.mjs';
import {questionnairePrompts} from './home-ui.mjs';

function element(tag,text='',className=''){
  const el=document.createElement(tag);
  el.textContent=text;
  if(className)el.className=className;
  return el;
}
function button(text,run,key){
  const el=element('button',text);el.type='button';el.onclick=run;el.dataset.returnKey=key;return el;
}
function coordinate(value){return value.toFixed(1);}
// The same words can describe what is true now or a future someone wants.
export function repeatedQuestionPrompt(definition,item){
  return definition.items.some(other=>other.id!==item.id&&other.statement===item.statement)?questionnairePrompts[item.frame]:null;
}
function contributionLabel(value){
  if(value===null)return 'No rating';
  if(value===0)return '0';
  return (value>0?'+':'−')+Number(Math.abs(value).toFixed(2));
}

// Both the results dialog and the discovery view explain the same unrounded
// calculation. A skipped question and a neutral rating have different effects.
export function compassExplanation(definition,score){
  const details=element('details','','compass-explanation');
  details.dataset.coverage=score.complete?'complete':score.plottable?'partial':'insufficient';
  const {axes,neutral,multiplier}=definition.scoring;
  details.append(element('summary','How this is calculated'),
    element('p','Each axis averages its rated statements. A rating of '+neutral+' counts as neutral. Skips and notes alone don’t count.'),
    element('p','Each step above neutral is worth '+multiplier+' points in the direction shown. Each step below goes the other way. Divide by the number of ratings on that axis to get the contributions below. Only the display is rounded.','field-help'));
  for(const [key,name] of [['x','Economic'],['y','Social']]){
    const axis=score.axes[key],rule=axes[key];
    const section=element('section'),heading=element('h4',name+' · '+axis.count+'/'+axis.items.length+' rated');
    const total=element('span',axis.value===null?'No score':coordinate(axis.value));
    heading.append(total);section.append(heading);
    if(axis.value===null){
      const needed=axis.minimum-axis.count;
      section.append(element('p','This axis needs '+needed+' more '+(needed===1?'rating':'ratings')+' for a score.','field-help'));
    }
    for(const {id,rating,direction,contribution} of axis.items){
      const question=definition.items.find(item=>item.id===id);
      const row=element('div','','compass-contribution');row.dataset.contribution=id;
      const target=direction===1?rule.positive:rule.negative;
      const value=rating===null?'Skipped or note only':rating+' · '+questionnaireRatingLabel(rating,definition.version);
      const line=element('div','','compass-contribution-line');
      const effect=rating===null?'Excluded':axis.value===null?'Pending':contributionLabel(contribution);
      line.append(element('span',value),element('strong',effect));
      row.append(element('p',id+'. '+question.statement));
      const prompt=repeatedQuestionPrompt(definition,question);
      if(prompt)row.append(element('p',prompt,'field-help'));
      row.append(element('p','Agreement points toward the '+target.toLowerCase()+' end.','field-help'),line);
      section.append(row);
    }
    details.append(section);
  }
  return details;
}
// A delayed refresh must never restore a group at the same coordinates
// from another questionnaire or scoring version.
function pointKey({version,keyVersion,x,y}){return [version,keyVersion,x,y].join(',');}
function groupPoints(points){
  const groups=new Map();
  for(const point of points){
    const key=pointKey(point);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(point);
  }
  return groups;
}

// Points use their unrounded scores. Labels alone round to one decimal.
export function compassPlot(points,onSelect=null,selectedKey=null){
  return plotGroups(groupPoints(points),onSelect,selectedKey);
}
function plotGroups(groups,onSelect,selectedKey,selectedPoint=null){
  const figure=element('figure','','compass-chart');
  figure.setAttribute('aria-label','Political compass. Economic left to right, social libertarian to authoritarian.');
  const plot=element('div','','compass-grid');
  const gridLines=element('div','','compass-grid-lines');gridLines.setAttribute('aria-hidden','true');
  plot.append(gridLines);
  for(const [side,text] of [['north','Authoritarian +10'],['south','Libertarian −10'],['west','Economic left −10'],['east','Economic right +10']]){
    figure.append(element('span',text,'compass-axis compass-'+side));
  }
  for(const [key,group] of groups){
    const {x,y}=group[0],many=group.length>1;
    const label=(many?group.length+' maps':group[0].label)+' at economic '+coordinate(x)+', social '+coordinate(y);
    const mark=element(onSelect?'button':'span',many?String(group.length):'','compass-point');
    mark.title=label;mark.setAttribute('aria-label',label);
    mark.style.left=(x+10)*5+'%';mark.style.top=(10-y)*5+'%';
    if(onSelect){
      mark.dataset.returnKey='compass-point:'+key;
      mark.type='button';mark.setAttribute('aria-pressed',String(key===selectedPoint||group.some(p=>p.mapId===selectedKey)));
      mark.onclick=()=>onSelect(group);
    }else mark.setAttribute('role','img');
    plot.append(mark);
  }
  figure.append(plot);return figure;
}

export function renderCompassDiscovery(host,library,maps){
  const community=library.c?.account?.community;
  // Derive the options exclusively from the current projection. Pausing
  // new starts does not remove shared work from an earlier version.
  const charts=new Map();
  for(const map of maps){
    if(map.unavailable||map.deletedAt||map.visibility!=='shared'||map.questionnaire?.status!=='submitted')continue;
    const {version}=map.questionnaire,definition=findQuestionnaire(version);
    if(!definition?.scoring)continue;
    const answers=questionnaireAnswers(map),score=explainQuestionnaireScore(answers,version);
    if(!score?.plottable||score.keyVersion!==definition.scoring.version)continue;
    if(!charts.has(version))charts.set(version,{definition,points:[],byMap:new Map()});
    const {points,byMap}=charts.get(version);
    const point={mapId:map.id,label:map.name+' · '+library.name(map),version,keyVersion:score.keyVersion,x:score.x,y:score.y};
    points.push(point);byMap.set(map.id,{map,point,answers,score});
  }
  const chart=charts.get(library.compassVersion)||charts.get(PILOT_VERSION)||charts.values().next().value;
  const {definition,points,byMap}=chart||{definition:questionnaireDefinition(PILOT_VERSION),points:[],byMap:new Map()};
  const {x,y}=definition.scoring.axes;
  library.compassVersion=definition.version;
  const panel=element('section','','compass-discovery');
  const title=definition.version===PILOT_VERSION?'U.S. pilot':questionnaireTitle(definition);
  panel.append(element('h2',title+' political compass'+(community?' for '+community.name:''),'visually-hidden'));
  if(charts.size>1){
    const label=element('label','Questionnaire and scoring version','compass-version');
    const select=element('select');select.id='compass-version';select.dataset.returnKey='compass-version';
    for(const {definition:form} of charts.values()){
      const option=element('option',form.title+' · '+form.version+' · '+form.scoring.version);
      option.value=form.version;select.append(option);
    }
    select.value=definition.version;
    select.onchange=async()=>{
      const version=select.value;
      if(community&&(!await library.checkCommunityDiscovery()||library.discoveryView!=='compass'))return;
      library.compassVersion=version;library.compassPoint=library.compassSelected=null;
      library.render();
      host.querySelector('#compass-version')?.focus();
    };
    label.append(select);panel.append(label);
  }
  const groups=groupPoints(points);
  const plotHost=element('div'),detail=element('section','','compass-detail');
  detail.setAttribute('aria-label','Maps on the compass');
  function mapButton(point){
    const b=button(point.label,()=>showMap(point.mapId,true),'compass-choice:'+point.mapId);b.className='compass-map-choice';return b;
  }
  function focusHeading(move){
    const h=detail.querySelector('h3');h.tabIndex=-1;
    h.dataset.returnKey=library.compassSelected?'compass-title:'+library.compassSelected:'compass-list:'+(library.compassPoint||'all');
    if(move){h.focus({preventScroll:true});h.scrollIntoView({block:'nearest'});}
  }
  function draw(){
    plotHost.replaceChildren(element('p',title,'compass-version-name'),plotGroups(groups,group=>{
      if(group.length===1)showMap(group[0].mapId,true);
      else showChoices(group,true,true);
    },library.compassSelected,library.compassPoint));
  }
  function showChoices(group,coincident=false,move=false){
    const key=coincident?pointKey(group[0]):null;
    if(community&&move)return library.openCommunityPoint({key});
    library.compassSelected=null;library.compassPoint=key;
    detail.replaceChildren(element('h3',coincident?'Maps at this point':'Plotted maps'));
    const list=element('div','','compass-map-list');for(const point of group)list.append(mapButton(point));
    if(group.length)detail.append(list);
    else detail.append(element('p',library.query?'No plotted maps match your search.':'Shared maps appear here with enough ratings on both axes. Use List to see maps without a point.'));
    if(coincident)detail.append(button('All plotted maps',()=>showChoices(points,false,true),'compass-all'));
    draw();focusHeading(move);
  }
  function showMap(id,move=false){
    if(community&&move)return library.openCommunityPoint({id});
    const entry=byMap.get(id);
    if(!entry){showChoices(points);return;}
    const {map,point,answers,score}=entry,key=pointKey(point),group=groups.get(key);
    library.compassSelected=id;library.compassPoint=group.length>1?key:null;
    const title=element('h3',map.name),owner=element('p','By '+library.name(map));
    owner.id='compass-map-owner';title.setAttribute('aria-describedby',owner.id);
    detail.replaceChildren(title,owner);
    detail.append(element('p','Economic '+coordinate(score.x)+' · Social '+coordinate(score.y),'compass-coordinates'),
      element('p','Coverage: economic '+score.xCount+'/'+x.items.length+' · social '+score.yCount+'/'+y.items.length,'field-help'));
    const open=button('Open worldview map',()=>library.readSharedMap(id),'compass-view:'+id);
    open.className='primary';
    const actions=element('div','','library-actions');actions.append(open);
    if(map.ownerId!==library.comparisonActor()){
      const compare=button('Compare with my map',()=>library.compareWithMine(id),'compass-compare:'+id);
      actions.append(compare);
    }
    const calculation=compassExplanation(definition,score);
    calculation.querySelector('summary').dataset.returnKey='compass-calculation:'+id;
    detail.append(actions,calculation);
    const responseList=element('details','','compass-answers');
    const answered=definition.items.filter(item=>answers[item.id]);
    const summary=element('summary','Shared answers ('+answered.length+')');
    summary.dataset.returnKey='compass-answers:'+id;responseList.append(summary);
    for(const item of answered){
      const answer=answers[item.id],row=element('div','','compass-answer');
      row.dataset.returnKey='compass-answer:'+id+':'+item.id;
      row.append(element('p',item.id+'. '+item.statement));
      const prompt=repeatedQuestionPrompt(definition,item);
      if(prompt)row.append(element('p',prompt,'field-help'));
      row.append(element('strong',questionnaireRatingLabel(answer.rating,definition.version)));
      if(answer.note)row.append(element('p',answer.note,'compass-note'));
      responseList.append(row);
    }
    const back=element('div','','library-actions');
    if(group.length>1)back.append(button('Maps at this point',()=>showChoices(group,true,true),'compass-group:'+id));
    back.append(button('All plotted maps',()=>showChoices(points,false,true),'compass-all'));
    detail.append(responseList,back);
    draw();focusHeading(move);
  }
  panel.append(plotHost,detail);host.append(panel);
  // Restore from the current visible maps only. A refresh can remove a map
  // from a group or change its coordinates while the reader is open.
  const group=groups.get(library.compassPoint);
  if(byMap.has(library.compassSelected))showMap(library.compassSelected);
  else if(group&&(community||group.length>1))showChoices(group,true);
  else showChoices(points);
  return points.length;
}
