import {PILOT_ITEMS,PILOT_VERSION,questionnaireAnswers,questionnaireRatingLabel,scoreQuestionnaire} from './questionnaire-model.mjs';

function element(tag,text='',className=''){
  const el=document.createElement(tag);
  el.textContent=text;
  if(className)el.className=className;
  return el;
}
function button(text,run){
  const el=element('button',text);el.type='button';el.onclick=run;return el;
}
function coordinate(value){return value.toFixed(1);}
function groupPoints(points){
  const groups=new Map();
  for(const point of points){
    const key=[point.x,point.y].join(',');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(point);
  }
  return groups.values();
}

// Points use their unrounded scores. Labels alone round to one decimal.
export function compassPlot(points,onSelect=null,selectedKey=null){
  const figure=element('figure','','compass-chart');
  figure.setAttribute('aria-label','Political compass. Economic left to right, social libertarian to authoritarian.');
  const plot=element('div','','compass-grid');
  const gridLines=element('div','','compass-grid-lines');gridLines.setAttribute('aria-hidden','true');
  plot.append(gridLines);
  for(const [side,text] of [['north','Authoritarian +10'],['south','Libertarian −10'],['west','Economic left −10'],['east','Economic right +10']]){
    figure.append(element('span',text,'compass-axis compass-'+side));
  }
  for(const group of groupPoints(points)){
    const {x,y}=group[0],many=group.length>1;
    const label=(many?group.length+' maps':group[0].label)+' at economic '+coordinate(x)+', social '+coordinate(y);
    const mark=element(onSelect?'button':'span',many?String(group.length):'','compass-point');
    mark.title=label;mark.setAttribute('aria-label',label);
    mark.style.left=(x+10)*5+'%';mark.style.top=(10-y)*5+'%';
    if(onSelect){
      mark.type='button';mark.setAttribute('aria-pressed',String(group.some(p=>p.mapId===selectedKey)));
      mark.onclick=()=>onSelect(group);
    }else mark.setAttribute('role','img');
    plot.append(mark);
  }
  figure.append(plot);return figure;
}

export function renderCompassDiscovery(host,library,maps){
  const panel=element('section','','compass-discovery');
  const points=[],byMap=new Map();
  for(const map of maps){
    if(map.unavailable||map.deletedAt||map.visibility!=='shared'||map.questionnaire?.version!==PILOT_VERSION||map.questionnaire.status!=='submitted')continue;
    const answers=questionnaireAnswers(map),score=scoreQuestionnaire(answers);
    if(!score.plottable)continue;
    const point={mapId:map.id,label:map.name+' · '+library.name(map),x:score.x,y:score.y};
    points.push(point);byMap.set(map.id,{map,point,answers,score});
  }
  const plotHost=element('div'),detail=element('section','','compass-detail');
  detail.setAttribute('aria-label','Maps on the compass');
  function mapButton(point){
    const b=button(point.label,()=>showMap(point.mapId,true));b.className='compass-map-choice';return b;
  }
  function focusHeading(move){
    if(move){const h=detail.querySelector('h3');h.tabIndex=-1;h.focus({preventScroll:true});h.scrollIntoView({block:'nearest'});}
  }
  function draw(){
    plotHost.replaceChildren(compassPlot(points,group=>{
      if(group.length===1)showMap(group[0].mapId,true);
      else showChoices(group,true,true);
    },library.compassSelected));
  }
  function showChoices(group,coincident=false,move=false){
    library.compassSelected=null;
    detail.replaceChildren(element('h3',coincident?'Maps at this point':'Plotted maps'));
    const list=element('div','','compass-map-list');for(const point of group)list.append(mapButton(point));
    if(group.length)detail.append(list);
    else detail.append(element('p',library.query?'No plotted maps match your search.':'Shared maps appear here once their questionnaire has at least two scored answers on each axis.'));
    if(coincident)detail.append(button('All plotted maps',()=>showChoices(points,false,true)));
    draw();focusHeading(move);
  }
  function showMap(id,move=false){
    const entry=byMap.get(id);
    if(!entry){showChoices(points);return;}
    const {map,answers,score}=entry;library.compassSelected=id;
    const title=element('h3',map.name);detail.replaceChildren(title,element('p','By '+library.name(map)));
    detail.append(element('p','Economic '+coordinate(score.x)+' · Social '+coordinate(score.y),'compass-coordinates'),
      element('p','Coverage: economic '+score.xCount+'/3 · social '+score.yCount+'/3','field-help'));
    const open=button('Open worldview map',()=>{
      const fresh=library.c.workspace.maps.find(m=>m.id===id&&!m.unavailable&&!m.deletedAt&&m.visibility==='shared'&&m.questionnaire?.status==='submitted');
      if(fresh)library.openSource(id);
      else{library.render();library.c.message('This shared map is no longer available.');}
    });open.className='primary';detail.append(open);
    const responseList=element('details','','compass-answers');
    const answered=PILOT_ITEMS.filter(item=>answers[item.id]);
    responseList.append(element('summary','Shared answers ('+answered.length+')'));
    for(const item of answered){
      const answer=answers[item.id],row=element('div','','compass-answer');
      row.append(element('p',item.id+'. '+item.statement),element('strong',questionnaireRatingLabel(answer.rating)));
      if(answer.note)row.append(element('p',answer.note,'compass-note'));
      responseList.append(row);
    }
    detail.append(responseList,button('All plotted maps',()=>showChoices(points,false,true)));
    draw();focusHeading(move);
  }
  panel.append(plotHost,detail);host.append(panel);
  if(byMap.has(library.compassSelected))showMap(library.compassSelected);
  else showChoices(points);
}
