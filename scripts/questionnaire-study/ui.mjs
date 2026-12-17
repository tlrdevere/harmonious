import {RATING_LABELS} from '../../dist/questionnaire-model.mjs';
import {compassPlot} from '../../dist/compass-ui.mjs';
import {catalog,createRevision,directions,evaluate,frames} from './model.mjs';

const main=document.querySelector('#study');
const versions=[],sessions=new Map();
// The fictional example uses a separate answer set from the blank short form.
const sample={...catalog[0],title:'Sample worldview'};
const prompts={
  status:'How accurately does this describe the present?',
  action:'Do you agree with this action or its expected effect?',
  goal:'Would you want this to be true in the future?',
  philosophy:'Do you agree with this principle or belief?'
};
// Only static markup is in the HTML shell. Treat everything typed as text.
function el(tag,text='',className='',id=''){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(id)node.id=id;
  if(text)node.textContent=text;
  return node;
}
function button(text,fn,style='',id=''){
  const b=el('button',text,style,id);
  b.type='button';b.onclick=fn;
  return b;
}
function field(caption,input){
  const label=el('label',caption);
  label.htmlFor=input.id;
  const block=el('div','','field');block.append(label,input);
  return block;
}
function choice(id,options,value,change){
  const select=el('select','','',id);
  if(Object.hasOwn(options,''))select.add(new Option(options[''],''));
  for(const [key,name] of Object.entries(options))if(key)select.add(new Option(name,key));
  select.value=value;
  select.onchange=()=>change(select.value);
  return select;
}
function write(id,value,limit,change,lines=2){
  const input=el(lines?'textarea':'input','','',id);
  if(lines)input.rows=lines;
  input.value=value;input.maxLength=limit;input.autocomplete='off';input.spellcheck=false;
  input.oninput=()=>change(input.value);
  return input;
}
function message(id){
  const label=el('p','','notice',id);label.tabIndex=-1;label.setAttribute('role','status');
  return label;
}
function heading(kicker,title,body,back=true){
  const top=el('div','','intro');
  if(back)top.append(button('←  Questionnaires',library,'quiet'));
  top.append(el('p',kicker,'kicker'),el('h1',title),el('p',body,'lede'));
  main.replaceChildren(top);
  const h=top.querySelector('h1');h.tabIndex=-1;h.focus({preventScroll:true});
  window.scrollTo(0,0);
}
const row=(...children)=>{const group=el('div','','row');group.append(...children);return group;};
function session(form){
  if(!sessions.has(form))sessions.set(form,{answers:{}});
  return sessions.get(form);
}
const spec=form=>form===sample?catalog[0]:form;
const revision=id=>id.split('-v').at(-1);
const formLabel=form=>(form.id==='custom'?'Draft ':'Version ')+revision(form.version);
const keyLabel=form=>!form.key?'Map only':
  (form.id==='custom'?'Trial scoring v':'U.S. scoring v')+revision(form.key);
const metadata=form=>formLabel(form)+'  ·  '+keyLabel(form);
function library(){
  heading('Worldview questionnaires','Where would you like to start?',
    'Try fictional answers and see how they become a map. You can return to skipped questions until you reload this tab.',false);
  const grid=el('div','','grid');
  for(const [index,form] of [...catalog,...versions].entries()){
    const card=el('article','','option'),state=session(form);
    const marker=el('span',form.key?'Map + Compass':'Map only',form.key?'marker':'marker unscored');
    const count=form.items.length;
    const start=button((state.result?'Review result':Object.keys(state.answers).length?'Resume':'Start')+'  →',
      ()=>state.result?results(form):answer(form),index===0?'primary':'');
    start.dataset.start=form.id==='custom'?form.version:form.id;
    start.setAttribute('aria-label',start.textContent.replace('  →','')+' '+form.title+' '+formLabel(form));
    card.append(row(marker,el('span',count+(count===1?' statement':' statements'),'small')),
      el('h2',form.title),el('p',form.description),row(start,el('span',formLabel(form),'small')));
    grid.append(card);
  }
  const sampleButton=button(sessions.has(sample)&&!session(sample).result?'Resume the sample  →':'See a sample result  →',()=>{
    if(!sessions.has(sample)){
      const state=session(sample);
      for(const [id,rating] of Object.entries({2:3,4:5,5:4,6:5,9:2,10:4,11:4}))state.answers[id]={rating,note:''};
      state.result=evaluate(spec(sample),state.answers);
    }
    if(session(sample).result)results(sample);else answer(sample);
  },'quiet','sample');
  const author=el('section','','invite');
  const copy=el('div');
  copy.append(el('h2','Design a questionnaire'),el('p','Choose your own statements, map frames and scoring rules. Try a new version without changing earlier results.'));
  author.append(copy,button('Open editor  →',editor,'','design'));
  main.append(grid,sampleButton,author);
}

function answer(form,focusId){
  const state=session(form),{answers}=state;
  heading(metadata(form),form.title,'Choose a rating or leave a note. Either one adds a node to your outline. Blank questions stay open.');
  const progress=el('p','','progress'),list=el('div','','stack'),error=message('answer-error');
  const update=()=>{
    const n=Object.values(answers).filter(a=>a.rating!==null||a.note.trim()).length;
    progress.textContent=n+' of '+form.items.length+' answered';
  };
  function updateAnswer(id,patch){
    const next={rating:null,note:'',...answers[id],...patch};
    if(next.rating===null&&!next.note)delete answers[id];else answers[id]=next;
    if(state.result){
      delete state.feedback;
      delete state.result;
    }
    update();error.textContent='';
  }
  for(const [i,item] of form.items.entries()){
    const {id,frame}=item;
    const panel=el('section','','panel');
    const label=el('h2',item.statement,'statement','item-'+id);
    const rating=choice('rating-'+id,{'':'Skip for now',...RATING_LABELS},answers[id]?.rating??'',
      value=>updateAnswer(id,{rating:value?Number(value):null}));
    rating.setAttribute('aria-labelledby',label.id+' prompt-'+id);
    const details=el('details'),note=write('note-'+id,answers[id]?.note||'',10000,note=>updateAnswer(id,{note}));
    details.open=!!note.value;
    details.append(el('summary','Optional note'),field('Note for statement '+(i+1),note));
    panel.append(el('p',String(i+1).padStart(2,'0')+'   ·   '+frames[frame],'frame '+frame),label,
      el('p',prompts[frame],'hint','prompt-'+id),rating,details);
    list.append(panel);
  }
  const submit=()=>{
    const result=evaluate(spec(form),answers);
    if(!result.nodes.length){
      error.textContent='Choose at least one rating or add a note to see your map.';
      error.focus();return;
    }
    state.result=result;
    results(form);
  };
  const actions=row(progress,button('See my outline  →',submit,'primary','build'));
  actions.classList.add('sticky');
  if(state.feedback)main.append(el('p','Changing an answer clears the feedback for your previous result.','notice'));
  main.append(list,error,actions);update();
  if(focusId)document.querySelector('#rating-'+focusId)?.focus();
}

function feedback(state){
  const box=el('section','','panel fit');
  const old=state.feedback,notice=message('feedback-status');
  const fit=choice('fit',{'':'Choose an answer',close:'Very close',partial:'Partly',misses:'It misses my views'},old?.fit||'',changed);
  const text=write('comment',old?.comment||'',1200,changed,3);
  function changed(){notice.textContent='';}
  const save=button('Keep in this tab',()=>{
    if(!fit.value){notice.textContent='Choose how well the point fits before keeping feedback.';fit.focus();return;}
    state.feedback=Object.freeze({fit:fit.value,comment:text.value});
    notice.textContent='Kept for this result until you change an answer or reload.';
  },'primary','save-feedback');
  const clear=button('Clear',()=>{
    delete state.feedback;fit.value='';text.value='';
    notice.textContent='Feedback cleared.';fit.focus();
  },'','clear-feedback');
  box.append(el('h2','Does this point reflect your views?'),
    el('p','Optional and visible only here. This won’t change your point or add anything to the map.'),
    field('How well does it fit?',fit),field('What did it miss? (optional)',text),row(save,clear),notice);
  if(old)notice.textContent='Kept in this tab.';
  return box;
}
const number=n=>n===null?'Pending':n.toFixed(1).replace('-','−');
function scoreCard(form,result){
  const {score,contributions}=result;
  const panel=el('section','','panel score','score-info');
  panel.append(el('h2','Your Compass'),el('p',keyLabel(form)+' · '+(score.xCount+score.yCount)+' of '+contributions.length+' eligible statements rated','small'));
  if(score.plottable){
    panel.append(compassPlot([{x:score.x,y:score.y,label:'Preview'}]));
  }else panel.append(el('p','Rate at least two statements on each axis for a point. A note alone still creates a node.','notice'));
  const totals=el('div','','totals');
  const breakdown=el('details');
  breakdown.append(el('summary','How this is calculated'),
    el('p','Each rating contributes from −10 to +10. We average each axis separately. Neutral counts as zero. Skips and notes do not count.'));
  for(const [axis,label] of [['x','Economic'],['y','Social']]){
    const values=contributions.filter(c=>c.axis===axis);
    const block=el('div');
    block.append(el('strong',label+' '+number(score[axis])),
      el('p',score[axis+'Count']+' of '+values.length+' rated','small'));
    totals.append(block);
    breakdown.append(el('h3',label));
    for(const {id,value} of values){
      const index=form.items.findIndex(item=>item.id===id),item=form.items[index];
      const line=el('div','','breakdown');
      line.append(el('strong',String(index+1)+' · '+frames[item.frame]),el('p',item.statement),
        el('p','Agreement points toward '+directions[item.direction].toLowerCase()+'.','small'),
        el('b',value===null?'Unrated':(value>0?'+':'')+value));
      breakdown.append(line);
    }
  }
  panel.append(totals,breakdown);
  return panel;
}
function results(form){
  const state=session(form),{result}=state;
  const left=form.items.length-result.nodes.length;
  heading(form===sample?'Fictional example':metadata(form),form.title,
    'Your outline has '+result.nodes.length+(result.nodes.length===1?' node. ':' nodes. ')+
    (left?'You can return to '+left+(left===1?' skipped statement.':' skipped statements.'):'You answered every statement.'));
  const actions=row(button('Edit answers',()=>answer(form),'primary','edit-answers'));
  if(left)actions.append(button('Answer skipped',()=>answer(form,form.items.find(item=>!result.nodes.some(n=>n.id===item.id)).id)));
  if(result.score?.plottable)actions.append(button('Review my point',()=>document.querySelector('#fit').focus(),'quiet'));
  main.append(actions);
  const layout=el('div','','results'),nodes=el('section','','panel','nodes');
  nodes.append(el('h2','Map outline'));
  if(!result.score)nodes.append(el('p','This questionnaire creates a map without a Compass score.'));
  for(const [frame,title] of Object.entries(frames)){
    const items=result.nodes.filter(n=>n.frame===frame);
    if(!items.length)continue;
    nodes.append(el('h3',title,'frame '+frame));
    for(const node of items){
      const branch=el('div','','branch '+frame);
      branch.append(el('strong',node.statement),el('p',RATING_LABELS[node.rating]||'Note only','rating'));
      if(node.note)branch.append(el('p',node.note,'note'));
      const edit=button('Change answer',()=>answer(form,node.id),'quiet');
      edit.setAttribute('aria-label','Change answer · '+title+' · '+node.statement);
      branch.append(edit);
      nodes.append(branch);
    }
  }
  if(result.score){
    const side=el('div','','stack');
    side.append(scoreCard(form,result));
    if(result.score.plottable)side.append(feedback(state));
    layout.append(side);
  }else layout.classList.add('unscored');
  layout.append(nodes);main.append(layout);
}

function template(source){
  return {source:source?.id||'blank',title:source?source.title+' (draft)':'',
    items:source?source.items.map(item=>({...item})):[{id:1,statement:'',frame:'status',direction:'none'}]};
}
// Compare keys only when the same questions are in the same frames. Do not
// reuse any real or example session responses for a different questionnaire.
function checkScoring(candidate,reference){
  const dialog=el('dialog');
  dialog.setAttribute('aria-labelledby','trial-title');
  const header=row(el('h2','Test scoring','','trial-title'),button('Close',()=>dialog.close()));
  dialog.append(header,el('p','Try a fictional person who gives every statement the same rating. This test leaves all drafts and results untouched.'));
  const output=el('div','','stack','trial-scores');
  output.setAttribute('role','status');
  const rating=choice('trial-rating',RATING_LABELS,'5',show);
  const comparable=reference&&reference.items.length===candidate.items.length&&candidate.items.every((item,i)=>{
    const prior=reference.items[i];
    return item.frame===prior.frame&&item.statement===prior.statement;
  });
  function show(){
    output.replaceChildren();
    const forms=comparable?[reference,candidate]:[candidate];
    for(const form of forms){
      const answers=Object.fromEntries(form.items.map(({id})=>[id,{rating:Number(rating.value)}]));
      const {score}=evaluate(form,answers);
      const box=el('div','','trial');
      const label=form===candidate?'Current draft':form.id==='custom'?'Previous version':'Original questionnaire';
      box.append(el('strong',label),el('p',form.title+' · '+keyLabel(form),'small'));
      if(score)box.append(el('b','Economic '+number(score.x)+'  ·  Social '+number(score.y)));
      else box.append(el('p','These answers build an outline without a Compass point.'));
      output.append(box);
    }
    if(reference&&!comparable)output.append(el('p','Only this draft is shown because the statements or frames differ.','small'));
  }
  dialog.append(field('Answer for every statement',rating),output);
  dialog.onclose=()=>dialog.remove();
  main.append(dialog);show();dialog.showModal();
}
let draft=template(catalog[0]),dirty=false;
function editor(){
  heading('Questionnaire editor','Design a questionnaire',
    'Choose a frame for each statement. You can also decide whether agreeing with it moves a point on the Compass.');
  const last=versions.at(-1);
  const controls=el('section','','panel settings');
  const templates=choice('template',{short:'U.S. essentials',full:'U.S. worldview',local:'Local participation',blank:'Blank questionnaire'},draft.source,()=>{});
  const reset=button('Use template',()=>{
    if(dirty&&!confirm('Replace the current draft? Earlier versions will stay in this tab.'))return;
    draft=template(catalog.find(form=>form.id===templates.value));dirty=false;
    editor();document.getElementById('title').focus();
  });
  function change(){dirty=true;error.textContent='';}
  const title=write('title',draft.title,90,value=>{draft.title=value;change();},0);
  controls.append(row(field('Start from',templates),reset),field('Questionnaire title',title),
    el('p','Use at least two statements per axis for a Compass. A new version starts with blank answers. Earlier versions stay available in this tab.','small'));
  if(last)controls.append(el('p','Latest version · '+metadata(last),'small'));
  const list=el('div','','stack');
  const error=message('version-error');
  const count=el('p','','progress');
  const add=button('Add statement',()=>{
    const id=Math.max(0,...draft.items.map(item=>item.id))+1;
    draft.items.push({id,frame:'status',statement:'',direction:'none'});change();render();
    document.getElementById('statement-'+id).focus();
  },'','add-item');
  function totals(){
    const n=draft.items.length;
    count.textContent=n+(n===1?' statement':' statements')+' · '+draft.items.filter(x=>x.direction!=='none').length+' scored';
    add.disabled=n>=30;
  }
  function render(){
    list.replaceChildren();
    for(const [i,item] of draft.items.entries()){
      const {id}=item,position=String(i+1);
      const panel=el('div','','panel');
      const statement=write('statement-'+id,item.statement,500,value=>{item.statement=value;change();});
      const frame=choice('frame-'+id,frames,item.frame,value=>{item.frame=value;change();});
      const direction=choice('direction-'+id,directions,item.direction,value=>{item.direction=value;change();totals();});
      const remove=button('Remove',()=>{
        draft.items.splice(i,1);change();render();
        const next=draft.items[i]||draft.items.at(-1);
        (next?document.getElementById('statement-'+next.id):add).focus();
      },'quiet remove');
      remove.setAttribute('aria-label','Remove statement '+position);
      remove.dataset.remove=id;
      panel.append(field('Statement '+position,statement),
        row(field('Frame',frame),field('On agreement',direction),remove));
      list.append(panel);
    }
    totals();
  }
  function validated(action){
    let form;
    try{
      form=createRevision(draft,last);
    }catch(e){error.textContent=e.message;error.focus();return;}
    action(form);
  }
  const check=button('Test scoring',()=>validated(form=>{
    checkScoring(form,last||catalog.find(source=>source.id===draft.source));
  }),'','test-scoring');
  const create=button('Try this version  →',()=>validated(form=>{
    versions.push(form);dirty=false;
    answer(form);
  }),'primary','create-version');
  render();
  const actions=row(count,check,create);actions.classList.add('sticky','editor-actions');
  main.append(controls,list,add,error,actions);
}
document.querySelector('#home').onclick=library;
library();
