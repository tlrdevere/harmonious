import {questionnaireDefinitions,offeredQuestionnaires,RATING_LABELS} from '../../dist/questionnaire-catalog.mjs';
import {createRevision,directions,evaluate,frames} from '../questionnaire-study/model.mjs';
import {createProposal,inspectProposal,proposalDigest} from '../questionnaire-publication.mjs';

const main=document.querySelector('#editor');
const catalog=questionnaireDefinitions(),active=new Set(offeredQuestionnaires().map(q=>q.version));
const prompts={
  status:'How accurately does this describe the present?',
  action:'How much do you agree with this action or its expected effect?',
  goal:'Would this describe a future you want?',
  philosophy:'How much do you agree with this underlying belief or principle?'
};
let dirty=false;
function el(tag,text='',className='',id=''){
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  if(className)n.className=className;
  if(id)n.id=id;
  return n;
}
function group(style,...nodes){
  const n=el('div','',style);n.append(...nodes);return n;
}
function button(label,click,id='',style=''){
  const n=el('button',label,style,id);n.type='button';n.onclick=click;return n;
}
function field(label,id,value,save,options){
  const select=typeof options==='object';
  const input=el(select?'select':options>100?'textarea':'input','','',id);
  const caption=el('label',label);caption.htmlFor=id;
  if(select){
    for(const [v,name] of options)input.add(new Option(name,v));
    input.onchange=()=>save(input.value);
  }else{
    input.autocomplete='off';input.maxLength=options;
    if(options>100)input.rows=3;
    input.oninput=()=>save(input.value);
  }
  input.value=value;
  return group('field',caption,input);
}
function heading(step,title,intro,back){
  const h=el('h1',title),head=el('div','','intro');h.tabIndex=-1;
  if(back)head.append(button('← '+back[0],back[1],'back','quiet'));
  head.append(el('p',step,'kicker'),h,el('p',intro,'lede'));
  main.replaceChildren(head);
  window.scrollTo(0,0);h.focus({preventScroll:true});
}
// Ignore a late file read or digest after the user has left the screen.
function task(){
  const alert=el('p','','notice','error');alert.tabIndex=-1;alert.setAttribute('role','alert');
  async function run(promise,show){
    const title=main.querySelector('h1');
    main.inert=true;
    try{
      const data=await promise;
      if(title.isConnected){main.inert=false;show(data);}
    }catch(error){
      if(!alert.isConnected)return;
      main.inert=false;
      alert.textContent=error.message;alert.focus();
    }finally{if(title.isConnected)main.inert=false;}
  }
  return {alert,run};
}
function itemsOf(definition){
  const keys=new Map();
  for(const [axis,pair] of [['x',['left','right']],['y',['down','up']]])
    for(const {id,direction} of definition.scoring?.axes[axis].items||[])keys.set(id,pair[direction===1?1:0]);
  return definition.items.map(({id,frame,statement,topic,core})=>({id,frame,statement,topic,core,direction:keys.get(id)||'none'}));
}
const keyName=d=>d.scoring?.version||'Map only';
const blankItem=id=>({id,statement:'',frame:'status',topic:'',core:true,direction:'none'});
function draft(source,revision=false){
  return {action:'publish',author:'',id:revision?source.id:'',title:source?.title||'',
    description:source?.description||'',items:source?itemsOf(source):[blankItem(1)]};
}
function home(){
  if(dirty&&!confirm('Discard your draft and any trial answers?'))return;
  dirty=false;
  heading('Questionnaire design','Questionnaire editor',
    'Write statements, test them with fictional answers and prepare a proposal for the site administrator. Only an approved release changes what participants can start.');
  const file=el('input','','','proposal-file'),{alert,run}=task();
  file.type='file';file.hidden=true;file.accept='.json,application/json';
  file.onchange=()=>{
    const selected=file.files[0];file.value='';
    if(!selected)return;
    run((async()=>{
      if(selected.size>256000)throw Error('Choose a proposal smaller than 256 KB.');
      let proposal;
      try{proposal=JSON.parse(await selected.text());}catch{throw Error('Choose a JSON proposal from the editor.');}
      return inspect(proposal);
    })(),review);
  };
  main.append(group('actions',button('Start from scratch',()=>edit(draft()),'blank','primary'),
    button('Open proposal',()=>file.click(),'open'),file),alert);
  const list=el('div','','stack list');
  list.append(el('h2','Released questionnaires'),
    el('p','Copy a version to give it a new identity. Revise the latest version to keep the same identity and issue a new version.'));
  for(const source of catalog){
    const {version,title,id}=source;
    const latest=catalog.filter(q=>q.id===id).at(-1)===source;
    const actions=group('actions');
    const add=(name,fn,style='')=>{
      const b=button(name,fn,'',style);b.setAttribute('aria-label',name+' '+version);actions.append(b);
    };
    add('Copy',()=>edit(draft(source)));
    if(latest)add('Revise',()=>edit(draft(source,true),true));
    if(active.has(version))add('Retire',()=>retire({action:'retire',author:'',version}),'quiet remove');
    const row=group('panel catalog-item',group('',el('h3',title),
      el('p',version+' · '+source.items.length+(source.items.length===1?' statement':' statements')+' · '+keyName(source)+(active.has(version)?'':' · Retired'))),actions);
    list.append(row);
  }
  main.append(list);
}
function edit(change,revision=false){
  heading('Draft questionnaire',revision?'Propose a revision':'Create a questionnaire',
    'Use one statement per idea. Choose its frame and whether agreement moves a Compass point. Participants can skip any statement.',
    ['Editor home',home]);
  const {alert,run}=task();
  const touched=()=>{dirty=true;alert.textContent='';};
  const text=(label,name,limit)=>field(label,name,change[name],v=>{change[name]=v;touched();},limit);
  const slug=text('Questionnaire ID','id',48);
  slug.querySelector('input').readOnly=revision;
  const instructions=el('p',revision?'Earlier versions and their saved answers stay unchanged.':
    'Choose a unique ID beginning with a letter. Use lowercase letters, numbers and single hyphens, such as neighborhood-life.','hint','slug-help');
  slug.querySelector('input').setAttribute('aria-describedby',instructions.id);
  main.append(group('panel settings',group('row',text('Author name','author',80),slug),instructions,
    text('Title','title',90),text('Description','description',240)),
    el('h2','Statements'),el('p','Use map only for an outline without a score. For a Compass, assign at least two statements to each axis. Agreement and disagreement move in opposite directions.','hint'));
  const list=group('stack compact'),count=el('p','','count');
  count.setAttribute('role','status');
  const issued=revision?catalog.filter(q=>q.id===change.id).flatMap(q=>q.items):[];
  let nextId=Math.max(0,...issued.map(item=>item.id),...change.items.map(item=>item.id))+1;
  const add=button('Add statement',()=>{
    const item=blankItem(nextId++);change.items.push(item);
    touched();render();document.getElementById('statement-'+item.id).focus();
  },'add');
  function totals(){
    const n=change.items.length,scored=change.items.filter(item=>item.direction!=='none').length;
    count.textContent=n+(n===1?' statement':' statements')+' · '+scored+' scored';
    add.disabled=n>=30||!Number.isSafeInteger(nextId);
  }
  function render(){
    list.replaceChildren();
    for(const [index,item] of change.items.entries()){
      const remove=button('Remove',()=>{
        change.items.splice(index,1);touched();render();
        const next=change.items[index]||change.items.at(-1);
        (next?document.getElementById('statement-'+next.id):add).focus();
      },'remove-'+item.id,'quiet remove');
      remove.setAttribute('aria-label','Remove statement '+item.id);
      const control=(label,name,options)=>{
        const f=field(label,name+'-'+item.id,String(item[name]),v=>{
          item[name]=name==='core'?v==='true':v;touched();
          if(name==='direction')totals();
        },options);
        f.lastElementChild.setAttribute('aria-label',label+' for statement '+item.id);
        return f;
      };
      list.append(group('panel',group('row',el('h3','Statement '+item.id,'frame'),remove),
        control('Wording','statement',500),
        group('row',control('Topic','topic',60),control('Frame','frame',Object.entries(frames))),
        group('row',control('Section','core',[['true','Core'],['false','Additional']]),
          control('On agreement','direction',Object.entries(directions)))));
    }
    totals();
  }
  render();
  const next=button('Review proposal',()=>run((async()=>{
    if(!revision&&catalog.some(q=>q.id===change.id.trim()))throw Error('Choose a unique ID or select Revise from the editor home.');
    return inspect(await createProposal(change));
  })(),review),'review','primary');
  main.append(list,alert,group('row sticky',count,add,next));
}
function retire(change){
  const source=catalog.find(q=>q.version===change.version);
  heading('Retirement proposal',source.title,'Retiring '+source.version+' stops new starts. People can still finish drafts and work with existing maps.',
    ['Editor home',home]);
  const {alert,run}=task();
  const author=field('Author name','author',change.author,v=>{change.author=v;dirty=true;alert.textContent='';},80);
  main.append(group('panel',author,alert,button('Review retirement',()=>run(createProposal(change).then(inspect),review),'review','primary')));
}
async function inspect(proposal){
  const {previous,definition}=await inspectProposal(proposal);
  return {proposal,previous,definition,digest:await proposalDigest(proposal)};
}

function differences(previous,definition){
  const list=el('ul','','changes','differences');
  function compare(name,a,b){
    if(a===b)return;
    const row=el('li');row.append(el('b',name));
    if(a!==undefined)row.append(el('span','Previous · '+a,'prior'));
    if(b!==undefined)row.append(el('span','Proposed · '+b,'next'));
    list.append(row);
  }
  compare('Title',previous?.title,definition.title);
  compare('Description',previous?.description,definition.description);
  compare('Scoring',previous?keyName(previous):undefined,keyName(definition));
  const before=previous?itemsOf(previous):[],after=itemsOf(definition);
  const detail=item=>item&&[frames[item.frame],item.topic,item.core?'Core':'Additional',directions[item.direction],item.statement].join(' · ');
  const ids=items=>items.map(i=>i.id).join(', ');
  if(previous)compare('Statement order',ids(before),ids(after));
  for(const id of new Set([...before,...after].map(i=>i.id))){
    const a=before.find(i=>i.id===id),b=after.find(i=>i.id===id);
    if(!a||!b){
      compare('Statement '+id+(b?' added':' removed'),detail(a),detail(b));
      continue;
    }
    const label='Statement '+id+' · ';
    compare(label+'wording',a.statement,b.statement);
    compare(label+'topic',a.topic,b.topic);
    compare(label+'frame',frames[a.frame],frames[b.frame]);
    compare(label+'section',a.core?'Core':'Additional',b.core?'Core':'Additional');
    compare(label+'on agreement',directions[a.direction],directions[b.direction]);
  }
  return list;
}
function download(proposal,version){
  const url=URL.createObjectURL(new Blob([JSON.stringify(proposal,null,2)+'\n'],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=proposal.change.action+'-'+version+'.json';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function review(record){
  const {proposal,previous,definition,digest}=record;
  const change=proposal.change,form=definition||previous;
  const revise=()=>{
    const copy=structuredClone(change);
    if(definition)edit(copy,!!previous);
    else retire(copy);
  };
  heading(definition?'Release proposal':'Retirement proposal',form.title,
    definition?form.description:'Retirement stops future starts and keeps existing maps and drafts available.',
    ['Edit proposal',revise]);
  const exportFile=button('Download proposal',()=>{
    download(proposal,form.version);dirty=false;
    saved.textContent='Download requested. Keep the file for the administrator’s release review.';
  },'download','primary');
  const actions=group('actions');
  if(definition)actions.append(button('Participant preview',()=>preview(record),'preview'));
  const saved=el('p','','hint');saved.setAttribute('role','status');
  const identity=group('panel settings',el('h2',form.version),
    el('p','Proposed by '+change.author+' · '+keyName(form)),
    el('p','Only the site administrator can authorize a release. The proposal includes your author credit and excludes trial answers.'),
    actions,saved);
  actions.append(exportFile);
  const details=el('details','','digest');
  details.append(el('summary','Verify the proposal'),el('p','Before approval, compare both fingerprints with the release command.'),
    el('code','node scripts/review-questionnaire.mjs inspect '+change.action+'-'+form.version+'.json'),
    el('b','Catalog base'),el('code',proposal.base),el('b','Proposal'),el('code',digest));
  identity.append(details);main.append(identity);
  if(!definition)return;
  const scale=el('p',Object.entries(definition.ratingLabels).map(([n,label])=>n+' · '+label).join('   /   '),'hint');
  main.append(group('panel',el('h2',previous?'Changes from '+previous.version:'New questionnaire'),
    el('p','Rating scale','frame'),scale,differences(previous,definition)));
}
function preview(record,answers={}){
  const {definition}=record;
  heading('Participant preview',definition.title,definition.description,['Proposal',()=>review(record)]);
  const {items,scoring}=definition;
  main.append(el('p',items.length+(items.length===1?' statement':' statements')+' · '+(scoring?'Map and Compass':'Map only'),'frame'),
    el('p','Use fictional ratings and notes here. Each answer adds a node to your outline. Skips stay open. Returning to the proposal clears this trial.','hint'));
  function section(core){
    const list=group('stack compact');
    for(const {id,frame,topic,statement} of items.filter(item=>item.core===core)){
      const answer=answers[id]??={rating:null,note:''};
      const options=[['','Skip / unanswered'],...Object.entries(RATING_LABELS).map(([value,label])=>[value,value+' · '+label])];
      const rating=field('Your rating','rating-'+id,answer.rating??'',v=>{answer.rating=v?Number(v):null;},options);
      rating.lastElementChild.setAttribute('aria-describedby','text-'+id+' prompt-'+id);
      const note=field('Optional note','note-'+id,answer.note,v=>{answer.note=v;},10000);
      note.lastElementChild.setAttribute('aria-describedby','text-'+id);
      for(const f of [rating,note])f.lastElementChild.setAttribute('aria-label',f.firstChild.textContent+' for question '+id+' · '+frames[frame]);
      const extra=el('details');extra.open=!!answer.note;
      extra.append(el('summary','Add a note'),note);
      list.append(group('panel',el('p','Question '+id+' · '+frames[frame],'frame '+frame),el('p',topic,'small'),
        el('h2',statement,'statement','text-'+id),el('p',prompts[frame],'hint','prompt-'+id),rating,extra));
    }
    return list;
  }
  main.append(section(true));
  if(items.some(i=>!i.core)){
    const extras=el('details','','answer-group');extras.append(el('summary','Additional statements'),section(false));
    main.append(extras);
  }
  const {alert}=task();
  main.append(alert,group('actions compact',button('See trial results',()=>{
    if(!Object.values(answers).some(answer=>answer.rating!==null||answer.note.trim())){
      alert.textContent='Enter at least one rating or note to see the trial map.';alert.focus();return;
    }
    results(record,answers);
  },'results','primary')));
}
function results(record,answers){
  const {definition,previous}=record;
  const trial=form=>evaluate(createRevision({title:form.title,items:itemsOf(form)}),answers);
  const result=trial(definition);
  heading('Fictional responses','Trial results','Trial answers stay on this screen and in the participant preview. They cannot change a saved map.',
    ['Edit trial answers',()=>preview(record,answers)]);
  const metrics=form=>{
    const {score}=form===definition?result:trial(form);
    const panel=group('trial',el('strong',form.version+' · '+keyName(form)));
    if(!score){panel.append(el('p','The answers create a map without a Compass point.'));return panel;}
    const display=value=>value===null?'Insufficient ratings':Number(value.toFixed(2));
    panel.append(el('b','Economic '+display(score.x)+' · Social '+display(score.y)),
      el('p',score.xCount+' economic and '+score.yCount+' social ratings. Each axis needs at least two.','small'));
    return panel;
  };
  const comparison=group('panel',el('h2','Scoring preview'));
  if(previous){
    const same=previous.items.length===definition.items.length&&previous.items.every(a=>
      definition.items.some(b=>a.id===b.id&&a.frame===b.frame&&a.statement===b.statement));
    if(same)comparison.append(el('p','Both versions use the same trial answers.'),metrics(previous));
    else comparison.append(el('p','The statements or frames changed. Earlier answers do not carry over.'));
  }
  comparison.append(metrics(definition));
  const outline=group('panel outline',el('h2','Map outline'));
  for(const [frame,name] of Object.entries(frames)){
    const section=el('section','','branch '+frame);section.append(el('h3',name));
    const nodes=result.nodes.filter(n=>n.frame===frame);
    if(!nodes.length)section.append(el('p','No answers yet.','small'));
    for(const node of nodes){
      const article=el('article');article.append(el('strong',node.statement),el('p',RATING_LABELS[node.rating]||'No rating','rating'));
      if(node.note)article.append(el('p',node.note,'note'));
      section.append(article);
    }
    outline.append(section);
  }
  main.append(comparison,outline,group('actions compact',button('Back to proposal',()=>review(record),'return','primary')));
}
document.querySelector('#home').onclick=home;
home();
