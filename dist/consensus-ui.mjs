import {findQuestionnaire,questionnaireTitle} from './questionnaire-catalog.mjs';
import {consensusSources} from './consensus-sources.mjs';
import {findConsensus,CONSENSUS_MAX_PEOPLE} from './consensus-model.mjs';
import {renderConsensus} from './consensus-results.mjs';

const frameLabels={status:'Status Quo',action:'Transformative Action',goal:'Goal State',philosophy:'Philosophy'};
const element=(tag,text='',css='')=>{
  const el=document.createElement(tag);el.className=css;el.textContent=text;return el;
};
function button(title,run,id){
  const b=element('button',title);b.type='button';b.onclick=run;
  if(id)b.id='consensus-'+id;
  return b;
}
function labeled(parent,key,title,input){
  const label=element('label',title);
  input.id='consensus-'+key;label.htmlFor=input.id;
  const field=element('div','','group-field');
  field.append(label,input);parent.append(field);return input;
}
function selector(parent,key,title,options){
  const select=element('select');
  for(const [value,label] of options)select.add(new Option(label,value));
  return labeled(parent,key,title,select);
}
function panel(parent,id){
  const box=element('details');box.id='consensus-'+id;
  box.append(element('summary'));parent.append(box);return box;
}
function check(text,value,checked=false){
  const label=element('label','','group-check'),input=element('input');
  input.type='checkbox';input.value=value;input.checked=checked;
  label.append(input,element('span',text));return {label,input};
}

// No search state, private notes or calculated groups are written to the
// workspace, location or browser storage. Recheck the projection on every
// accepted refresh, before running a search and before following a source.
export class ConsensusUI{
  constructor(c){
    this.c=c;
    this.dialog=element('dialog');this.dialog.id='consensus-dialog';
    this.dialog.setAttribute('aria-labelledby','consensus-title');
    this.dialog.oncancel=e=>{e.preventDefault();this.close();};
    document.body.append(this.dialog);
    window.addEventListener('pagehide',()=>this.close(false));
    window.addEventListener('focus',()=>{
      if(this.session&&c.account&&!c.account.community&&!c.account.loading&&!this.busy)c.account.refresh();
    });
  }
  identity(){
    const c=this.c,a=c.account,g=a?.community;
    if(!c.ready||c.mode!=='library'||a?.facilitator?.context||a?.spaces?.leaving||
      c.accountMode&&(!a?.actor?.id||a.blocked||document.body.classList.contains('account-locked'))||
      g&&g.membershipId!==a.actor.id)return null;
    return JSON.stringify([a?.actor?.id,g?.id,g?.membershipId,g?.permissionRevision,g?.name,c.library.section,c.library.browsing,c.library.query]);
  }
  sources(){
    const lib=this.c.library;
    return consensusSources(this.c.workspace,map=>!lib.query||lib.matches(map.name+' '+lib.name(map)));
  }
  async checkAccess(identity){
    const account=this.c.account;
    // A poll can already be reading the workspace when the user clicks.
    // Wait for it to settle, then recheck access as of the click.
    if(account.refreshRequest){
      try{await account.refreshRequest;}catch{return false;}
      if(account!==this.c.account||this.identity()!==identity)return false;
    }
    return account.refresh();
  }
  async open(origin){
    const identity=this.identity();
    if(!identity||this.dialog.open||this.opening)return;
    this.opening=true;
    try{
      if(this.c.account&&!await this.checkAccess(identity)){
        this.c.message('Could not check shared maps. Finish any unsaved edits and try again.');return;
      }
      if(this.identity()!==identity)return;
      this.session={identity,trigger:origin==='pods'?'pod-groups':'discovery-groups'};
      this.draw(this.sources());
      this.dialog.showModal();this.title.focus({preventScroll:true});
    }finally{this.opening=false;}
  }
  close(restore=true){
    const session=this.session;
    if(!session)return;
    this.session=null;this.busy=false;
    this.dialog.close();this.dialog.replaceChildren();
    this.rows=this.controls=this.placeholder=this.results=this.notice=this.form=this.title=this.members=null;
    if(restore)document.getElementById(session.trigger)?.focus({preventScroll:true});
  }
  sync(){
    const session=this.session;
    if(!session)return;
    if(this.identity()!==session.identity)return this.close(false);
    const rows=this.sources();
    if(JSON.stringify(rows)!==session.projection){
      this.draw(rows,this.controls?.version?.value);
      this.notice.textContent='Shared maps changed. Review the available people and run a new search.';
      this.title.focus({preventScroll:true});this.dialog.scrollTop=0;
    }
  }
  async verified(run){
    const session=this.session,form=this.form;
    if(!session||this.busy)return;
    this.busy=true;
    form.inert=true;
    try{
      if(this.c.account&&!await this.checkAccess(session.identity)){
        if(session===this.session){
          this.close();this.c.message('Could not confirm access to these maps. Reopen Find groups to retry.');
        }
        return;
      }
      if(session!==this.session)return;
      this.sync();
      if(!this.session||this.form!==form)return;
      run();
    }finally{
      form.inert=false;
      if(session===this.session)this.busy=false;
    }
  }
  draw(rows,preferred){
    const dialog=this.dialog;
    this.session.projection=JSON.stringify(rows);this.rows=rows;
    this.controls={};this.members=new Map();
    const header=element('header'),intro=element('div');
    this.title=element('h2','Find groups');this.title.id='consensus-title';this.title.tabIndex=-1;
    intro.append(element('small',this.c.account?.community?.name||'Shared maps'),this.title);
    const refresh=button('Refresh',()=>this.verified(()=>{this.notice.textContent='Shared maps are up to date.';}),'refresh');
    const end=button('Close',()=>this.close(),'close');
    header.append(intro,refresh,end);
    const blurb=element('p','Find people with matching answers. Every pair must meet your criteria. This search creates no group, invitation or shared decision.','group-intro');
    this.notice=element('p','','consensus-notice');this.notice.setAttribute('role','status');
    const split=element('div','','consensus-columns');
    this.form=element('form');this.form.onsubmit=e=>{e.preventDefault();this.run();};
    this.results=element('section');this.results.id='consensus-results';this.results.setAttribute('aria-label','Group results');
    this.placeholder=element('aside','','group-empty');
    this.placeholder.append(element('h2','What counts as a match?'),
      element('p','Only ratings on the same statements count. Skipped questions and written notes are left out.'),
      element('p','Understanding a person’s point of view in a conversation doesn’t count as agreeing with them.'),
      element('p','Run a search to see where everyone agrees and check each pair’s answers.'));
    split.append(this.form,this.placeholder,this.results);
    dialog.replaceChildren(header,blurb,this.notice,split);
    if(this.c.library.query)blurb.append(' Using the current library filter.');
    if(!rows.length){
      split.replaceChildren(element('p','No shared questionnaire maps match here. Only submitted, shared maps in this space can take part.','group-empty'));
      return;
    }
    const versions=new Map();
    for(const row of rows){
      if(!versions.has(row.version))versions.set(row.version,new Set());
      versions.get(row.version).add(row.ownerId);
    }
    const choices=[...versions].sort((a,b)=>b[1].size-a[1].size).map(([id])=>[id,questionnaireTitle(findQuestionnaire(id))]);
    const version=selector(this.form,'version','Questionnaire',choices);
    if(versions.has(preferred))version.value=preferred;
    version.onchange=()=>this.configure(version);
    this.configure(version);
  }
  configure(version){
    const def=findQuestionnaire(version.value),form=this.form;
    form.replaceChildren(version.parentElement);
    const controls=this.controls={version,def,minimumPreference:2};
    const grid=element('div','','consensus-grid');form.append(grid);
    const topics=[...new Set(def.items.map(i=>i.topic))];
    controls.topic=selector(grid,'topic','Topic',[['','All topics'],...topics.map(t=>[t,t])]);
    controls.frame=selector(grid,'frame','Frame',[['all','All frames'],...Object.entries(frameLabels).filter(([f])=>def.items.some(q=>q.frame===f))]);
    controls.depth=selector(grid,'depth','Questions',[['all','All statements'],['core','Core only']]);
    controls.mode=selector(grid,'mode','Coverage',[['inclusive','Inclusive'],['exclusive','Exclusive']]);
    controls.alignment=selector(grid,'alignment','Match by',[['exact','Exact rating'],['direction','Direction']]);
    controls.threshold=selector(grid,'threshold','Pair threshold',[[100,'100%'],[90,'90%']]);
    const min=element('input');min.type='number';min.min=1;min.value=2;min.required=true;
    controls.minimum=labeled(form,'minimum','Minimum statements rated by both people',min);
    controls.rule=element('p','','group-rule');form.append(controls.rule);
    controls.questions=panel(form,'questions');
    controls.people=panel(form,'people');
    this.buildPeople();
    controls.hint=element('p','','group-rule');controls.hint.setAttribute('role','status');form.append(controls.hint);
    controls.run=button('Find matching groups',()=>this.run(),'run');controls.run.className='primary';
    form.append(controls.run);this.updateScope();
    for(const key of ['topic','frame','depth'])controls[key].onchange=()=>this.updateScope();
    for(const key of ['mode','alignment','threshold'])controls[key].onchange=()=>this.explain();
    min.oninput=()=>{
      if(min.validity.valid)controls.minimumPreference=Number(min.value);
      this.explain();
    };
  }
  updateScope(){
    const c=this.controls;
    const items=c.def.items.filter(q=>(!c.topic.value||q.topic===c.topic.value)&&
      (c.frame.value==='all'||q.frame===c.frame.value)&&(c.depth.value==='all'||q.core));
    c.items=items;
    c.minimum.max=Math.max(1,items.length);
    c.minimum.value=Math.max(1,Math.min(c.minimumPreference,items.length));
    const box=c.questions,summary=box.firstChild;
    const required=new Set([...box.querySelectorAll('input:checked')].map(input=>Number(input.value)));
    box.replaceChildren(summary,element('p','Both people must rate each checked statement. A neutral rating counts.','field-help'));
    const describe=()=>summary.textContent='Required statements · '+box.querySelectorAll('input:checked').length+' of '+items.length;
    for(const item of items){
      const {label,input}=check(frameLabels[item.frame]+' · '+item.statement,item.id,required.has(item.id));
      input.onchange=()=>{describe();this.resetResults();};
      box.append(label);
    }
    describe();this.explain();
  }
  explain(){
    const c=this.controls,inclusive=c.mode.value==='inclusive';
    c.minimum.disabled=!inclusive;
    c.minimum.parentElement.hidden=!inclusive;
    c.rule.textContent=(inclusive?'Gaps are allowed. Any opposite ratings rule out a pair. ':'Both people must rate every statement. At 90%, differences can include opposite ratings. ')+
      (c.alignment.value==='exact'?'Ratings must be identical to count as a match.':'Agree and strongly agree count together, as do both degrees of disagreement. Neutral matches only neutral.');
    this.resetResults();
  }
  buildPeople(){
    const c=this.controls,box=c.people,members=this.members=new Map();
    for(const row of this.rows){
      if(row.version!==c.version.value)continue;
      if(!members.has(row.ownerId))members.set(row.ownerId,{name:row.ownerName,maps:[]});
      members.get(row.ownerId).maps.push(row);
    }
    const all=[...members.entries()],cap=CONSENSUS_MAX_PEOPLE;
    box.append(element('p','Choose one shared map per person. Only unchanged questionnaire statements with a rating count.','field-help'));
    const search=element('input');search.type='search';
    if(all.length>12){
      labeled(box,'filter','Filter people or map titles',search);
      box.append(element('p','Select up to '+cap+' people. Filtering the list keeps your selections.','field-help'));
    }
    const clear=button('Clear selection',()=>{
      for(const m of members.values())m.input.checked=false;
      this.resetResults();
    });
    const list=element('div'),navigation=element('div','','group-pages');
    box.append(clear,list,navigation);
    let start=0;
    const show=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=all.filter(([,m])=>!term||m.name.toLowerCase().includes(term)||m.maps.some(r=>r.name.toLowerCase().includes(term)));
      const page=matches.slice(start,start+40);
      list.replaceChildren(...page.map(([,m])=>m.row));
      if(!page.length)list.append(element('p','No people match this filter.'));
      navigation.replaceChildren();
      if(matches.length<=40)return;
      const before=button('Previous',()=>{start-=40;show();}),after=button('Next',()=>{start+=40;show();});
      before.disabled=!start;after.disabled=start+40>=matches.length;
      navigation.append(before,element('span',(start+1)+'–'+(start+page.length)+' of '+matches.length),after);
    };
    search.oninput=()=>{start=0;show();};
    c.clearFilter=()=>{search.value='';search.oninput();};
    const counts=new Map();
    for(const [,m] of all)counts.set(m.name,(counts.get(m.name)||0)+1);
    const seen=new Map();
    for(const [id,m] of all){
      m.label=m.name;
      if(counts.get(m.name)>1){
        let n=seen.get(m.name)||0;
        do{m.label=m.name+' ('+(++n)+')';}while(counts.has(m.label));
        seen.set(m.name,n);
      }
      const multiple=m.maps.length>1;
      const {label,input}=check(m.label,id,!multiple&&members.size<=cap);
      m.input=input;m.source=multiple?null:m.maps[0];
      m.row=element('div','','group-person');m.row.append(label);
      const description=map=>map.name+' · '+Object.keys(map.ratings).length+' rated';
      if(multiple){
        const picker=element('select');picker.dataset.owner=id;
        picker.setAttribute('aria-label','Shared map for '+m.label);
        picker.add(new Option('Choose a map',''));
        m.maps.forEach((map,i)=>picker.add(new Option((i+1)+'. '+description(map),map.id)));
        picker.onchange=()=>{
          m.source=m.maps.find(map=>map.id===picker.value);
          input.checked=!!m.source;this.resetResults();
        };
        input.onchange=()=>{
          if(input.checked&&!m.source){input.checked=false;picker.focus();}
          this.resetResults();
        };
        m.row.append(picker);
      }else{
        m.row.append(element('small',description(m.source)));
        input.onchange=()=>this.resetResults();
      }
    }
    show();
  }
  selected(){
    return [...this.members.values()].filter(m=>m.input.checked&&m.source);
  }
  resetResults(){
    const c=this.controls,count=this.selected().length;
    c.people.firstChild.textContent='People · '+count+' of '+this.members.size+' selected';
    this.results.replaceChildren();this.results.hidden=true;
    const hint=!c.items.length?'No statements match. Try another topic or frame.':
      count>CONSENSUS_MAX_PEOPLE?'Choose up to '+CONSENSUS_MAX_PEOPLE+' people.':
      this.members.size<2?'This questionnaire needs shared maps from at least two people.':
      count<2?'Open People and choose at least two people to compare.':'';
    c.run.disabled=!!hint;
    this.notice.textContent='';c.hint.textContent=hint;c.hint.hidden=!hint;
    this.placeholder.hidden=false;
  }
  run(){
    const c=this.controls;
    if(c.run.disabled||!this.form.reportValidity())return;
    return this.verified(()=>{
      const people=new Map(this.selected().map(m=>[m.source.ownerId,{...m.source,label:m.label,definition:c.def}]));
      const options={mode:c.mode.value,threshold:Number(c.threshold.value),alignment:c.alignment.value,
        minimum:c.minimum.disabled?1:Number(c.minimum.value),items:c.items.map(q=>q.id),
        required:[...c.questions.querySelectorAll('input:checked')].map(input=>Number(input.value))};
      const input=[...people].map(([id,{version,ratings}])=>({id,version,ratings}));
      const result=findConsensus(input,options);
      this.notice.textContent='';this.placeholder.hidden=true;this.results.hidden=false;
      renderConsensus(this.results,result,people,c.items,options,(person,item,nodeId)=>{
        this.verified(()=>{
          this.close(false);
          if(item.frame!=='philosophy')return this.c.library.openSource(person.id,nodeId);
          this.c.questionnaire.open(person.id,'philosophy',true);
          const answer=[...document.querySelectorAll('[data-philosophy-node]')].find(node=>node.dataset.philosophyNode===nodeId);
          if(answer){answer.tabIndex=-1;answer.focus();}
        });
      },ids=>{
        for(const [id,m] of this.members)m.input.checked=ids.includes(id);
        this.resetResults();c.clearFilter();c.people.open=true;c.people.firstChild.focus();
        c.people.firstChild.scrollIntoView({block:'start'});
      });
      const summary=[questionnaireTitle(c.def),c.mode.selectedOptions[0].text,c.alignment.selectedOptions[0].text];
      this.results.firstChild.append(element('small',summary.join(' · ')));
      const adjust=button('Adjust search',()=>{c.version.focus();this.dialog.scrollTop=0;},'adjust');
      this.results.firstChild.append(adjust);
    });
  }
}
