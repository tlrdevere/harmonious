const el=(tag,text='',cls='')=>{
  const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
};
const action=(title,fn)=>{
  const button=el('button',title);button.type='button';button.onclick=fn;return button;
};
const why={
  required:'A required statement is missing a rating.',
  coverage:'Exclusive matching needs a rating on every statement.',
  overlap:'Too few statements rated by both people.',
  opposed:'Opposing ratings rule out an inclusive match.',
  threshold:'Below the selected threshold.'
};
const outcome={matched:'Match',different:'Different ratings',opposed:'Opposite sides',missing:'Missing rating'};
const frames={status:'Status Quo',goal:'Goal State',action:'Transformative Action',philosophy:'Philosophy'};
const percent=pair=>pair.percent==null?'No overlap':Number(pair.percent.toFixed(1))+'%';
const evidence=pair=>percent(pair)+' · '+pair.matched+' of '+pair.overlap+' shared ratings match';
const nameList=names=>new Intl.ListFormat('en',{type:'conjunction'}).format(names);

// Render detailed evidence only when requested. A large group can have
// hundreds of pairs, each with up to thirty statements and two sources.
function pairDetail(pair,people,scope,openNode){
  const detail=el('details','','consensus-pair');
  detail.dataset.a=pair.a;detail.dataset.b=pair.b;
  const left=people.get(pair.a),right=people.get(pair.b);
  const summary=el('summary');
  summary.append(el('span',left.label+' and '+right.label),el('small',evidence(pair)));
  detail.append(summary);
  if(pair.reason)detail.append(el('p',why[pair.reason],'group-reason'));
  detail.ontoggle=()=>{
    if(!detail.open||detail.querySelector('ol'))return;
    const list=el('ol');
    for(const result of pair.items){
      const item=scope.find(q=>q.id===result.id),row=el('li');
      row.append(el('small',frames[item.frame]+' · '+outcome[result.status]),el('p',item.statement));
      for(const person of [left,right]){
        const rating=person.ratings[item.id],nodeId=person.nodes[item.id];
        const label=person.label+' · '+(person.changed.includes(item.id)?'Edited statement excluded':person.definition.ratingLabels[rating]||'No rating');
        if(nodeId&&rating){
          const link=action(label,()=>openNode(person,item,nodeId));
          link.title='Open the source answer';
          link.setAttribute('aria-label',label+' · Open source answer');
          row.append(link);
        }else row.append(el('span',label,'group-unrated'));
      }
      list.append(row);
    }
    detail.append(list);
  };
  return detail;
}

function sharedItems(group,people,scope,alignment){
  return scope.filter(({id})=>{
    const values=group.ids.map(owner=>people.get(owner).ratings[id]);
    if(!values.every(Number.isInteger))return false;
    return values.every(n=>alignment==='exact'?n===values[0]:Math.sign(n-3)===Math.sign(values[0]-3));
  });
}

export function renderConsensus(host,result,people,scope,options,openNode,narrow){
  const {groups,pairs,partial}=result;
  const heading=el('h2',groups.length+(partial?'+':'')+(groups.length===1?' matching group':' matching groups'));
  heading.tabIndex=-1;
  const intro=el('div','','consensus-results-heading');
  intro.append(heading,el('p',people.size+' people · '+scope.length+' statements · '+options.threshold+'% minimum'));
  host.replaceChildren(intro);
  if(partial)host.append(el('p','Only part of the search is shown. Choose fewer people or require more answers to narrow it down.','consensus-notice'));
  if(groups.length)host.append(el('p','Each group includes everyone who can join it without breaking a pair’s match. A person can appear in several groups.','field-help'));
  else host.append(el('p','No group met every condition. Review the pairs below to see where ratings differ or are missing.'));
  const byName=(a,b)=>a.label.localeCompare(b.label);
  for(const group of groups){
    const members=group.ids.map(id=>people.get(id)).sort(byName);
    const common=sharedItems(group,people,scope,options.alignment);
    const card=el('article','','consensus-group');
    card.append(el('h3',nameList(members.map(m=>m.label))),
      el('p',common.length+' of '+scope.length+' statements match across the whole group.','group-coverage'),
      el('p',(group.pairs.length>1?'Lowest pair match · ':'')+evidence(group.weakest),'group-lowest'));
    if(common.length){
      const all=el('details'),items=el('ul');
      all.append(el('summary','What everyone matched on'));
      for(const item of common){
        const n=members[0].ratings[item.id];
        const position=options.alignment==='exact'?members[0].definition.ratingLabels[n]:n>3?'Agree':n<3?'Disagree':'Neutral';
        const li=el('li');
        li.append(el('small',frames[item.frame]+' · '+position),el('p',item.statement));
        items.append(li);
      }
      all.append(items);card.append(all);
    }else card.append(el('p','Different pairs matched on different statements. No single statement has a matching rating from everyone.','consensus-notice'));
    const showPairs=container=>{
      for(const pair of group.pairs)container.append(pairDetail(pair,people,scope,openNode));
    };
    if(group.pairs.length<=6)showPairs(card);
    else{
      const pairsList=el('details');
      pairsList.append(el('summary','Inspect '+group.pairs.length+' pairs'));
      pairsList.ontoggle=()=>{if(pairsList.open&&pairsList.childElementCount===1)showPairs(pairsList);};
      card.append(pairsList);
    }
    if(group.ids.length>2||group.ids.length<people.size)card.append(action('Choose a subset of this group',()=>narrow(group.ids)));
    host.append(card);
  }
  const excluded=pairs.filter(pair=>!pair.qualifies);
  if(excluded.length){
    const other=el('details');other.id='consensus-other-pairs';
    other.append(el('summary','Pairs outside the criteria ('+excluded.length+')'));
    for(const pair of excluded)other.append(pairDetail(pair,people,scope,openNode));
    host.append(other);
  }
  heading.focus({preventScroll:true});heading.scrollIntoView({block:window.matchMedia('(max-width:790px)').matches?'start':'nearest'});
}
