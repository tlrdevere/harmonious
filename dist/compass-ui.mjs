import {PILOT_VERSION,questionnaireDefinition} from './questionnaire-catalog.mjs';
import {questionnaireAnswers,questionnaireRatingLabel,scoreQuestionnaire} from './questionnaire-model.mjs';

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
function pointKey({x,y}){return [x,y].join(',');}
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
  // This discovery view is for the U.S. pilot only. Never combine points
  // from a different version, even when its question numbers match.
  const definition=questionnaireDefinition(PILOT_VERSION),{x,y}=definition.scoring.axes;
  const panel=element('section','','compass-discovery');
  panel.append(element('h2','U.S. pilot political compass'+(community?' for '+community.name:''),'visually-hidden'));
  const points=[],byMap=new Map();
  for(const map of maps){
    if(map.unavailable||map.deletedAt||map.visibility!=='shared'||map.questionnaire?.version!==definition.version||map.questionnaire.status!=='submitted')continue;
    const answers=questionnaireAnswers(map),score=scoreQuestionnaire(answers,map.questionnaire.version);
    if(!score.plottable)continue;
    const point={mapId:map.id,label:map.name+' · '+library.name(map),x:score.x,y:score.y};
    points.push(point);byMap.set(map.id,{map,point,answers,score});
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
    plotHost.replaceChildren(plotGroups(groups,group=>{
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
    else detail.append(element('p',library.query?'No plotted maps match your search.':'Shared maps appear here once their questionnaire has at least two scored answers on each axis.'));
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
    detail.append(actions);
    const responseList=element('details','','compass-answers');
    const answered=definition.items.filter(item=>answers[item.id]);
    const summary=element('summary','Shared answers ('+answered.length+')');
    summary.dataset.returnKey='compass-answers:'+id;responseList.append(summary);
    for(const item of answered){
      const answer=answers[item.id],row=element('div','','compass-answer');
      row.dataset.returnKey='compass-answer:'+id+':'+item.id;
      row.append(element('p',item.id+'. '+item.statement),element('strong',questionnaireRatingLabel(answer.rating,definition.version)));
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
