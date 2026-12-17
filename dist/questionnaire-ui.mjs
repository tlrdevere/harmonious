import {stableJSON} from './account-model.mjs';
import {synchronizeIdeas} from './adoption.mjs';
import {validateWorkspace} from './workspace.mjs';
import {PILOT_VERSION,findQuestionnaire,questionnaireDefinition} from './questionnaire-catalog.mjs';
import {questionnaireNodeSummary,questionnaireRatingLabel,canStartQuestionnaire,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,addQuestionnaireAnswers,questionnaireAnswers,scoreQuestionnaire,changeQuestionnaireAnswer} from './questionnaire-model.mjs';
import {compassPlot} from './compass-ui.mjs';
import {betaSignupNotice} from './home-ui.mjs';
import {communityMapAudience,communityQuestionnaireOffered,communityShareAction} from './community-sharing-ui.mjs';

const qFrames={status:'Status Quo',action:'Transformative Action',goal:'Goal State',philosophy:'Philosophy'};
const qPrompts={status:'How accurately does this describe the present?',action:'How much do you agree with this action or its expected effect?',goal:'Would this describe a future you want?',philosophy:'How much do you agree with this underlying belief or principle?'};
const qPilot=questionnaireDefinition(PILOT_VERSION);
const qCoreCount=qPilot.items.filter(item=>item.core).length;
const qOptionalCount=qPilot.items.length-qCoreCount;
const qAnswered=answer=>answer.rating!==null||!!answer.note.trim();
const qById=id=>document.getElementById(id);
function qEl(tag,text='',cls=''){
  const element=document.createElement(tag);
  if(text)element.textContent=text;
  if(cls)element.className=cls;
  return element;
}
function qButton(text,run,id=''){
  const b=qEl('button',text);b.type='button';b.onclick=run;if(id)b.id=id;return b;
}
// Keep the visible label first for speech input. Number and frame distinguish
// controls in a screen reader's form list, even for identical statements.
function qItemControl(control,label,item){
  control.setAttribute('aria-label',label+' for question '+item.id+' · '+qFrames[item.frame]);
  return control;
}
function qField(label,control,id,item){
  const field=qEl('div','','questionnaire-field'),caption=qEl('label',label);
  if(item)qItemControl(control,label,item);
  control.id=id;caption.htmlFor=id;field.append(caption,control);return field;
}
function qRating(item,answer,labels){
  const select=qEl('select'),skip=qEl('option','Skip / unanswered');skip.value='';select.append(skip);
  select.setAttribute('aria-describedby','questionnaire-statement-'+item.id+' questionnaire-prompt-'+item.id);
  for(const [value,label] of Object.entries(labels)){
    const option=qEl('option',value+' · '+label);option.value=value;select.append(option);
  }
  select.value=answer?.rating??'';
  const field=qField('Your rating',select,'questionnaire-rating-'+item.id,item);
  // A native select cannot wrap. At large text sizes also show the selected
  // wording beneath it without duplicating the screen reader announcement.
  const value=qEl('span','','questionnaire-rating-value');value.setAttribute('aria-hidden','true');
  const sync=()=>{value.textContent=labels[select.value]||'';};
  select.addEventListener('input',sync);sync();field.append(value);return field;
}
function qNote(item,answer){
  const area=qEl('textarea');area.maxLength=10000;area.rows=2;area.value=answer?.note||'';
  area.setAttribute('aria-describedby','questionnaire-statement-'+item.id);
  return qField('Optional note',area,'questionnaire-note-'+item.id,item);
}
function qReadAnswer(id){
  const value=qById('questionnaire-rating-'+id).value;
  return {rating:value?Number(value):null,note:qById('questionnaire-note-'+id).value};
}

export class QuestionnaireUI{
  constructor(controller){
    this.c=controller;
    const button=(where,id,label,run)=>{
      const b=qButton(label,run,id);b.hidden=true;qById(where).before(b);return b;
    };
    this.start=button('new-map','map-questionnaire','Start questionnaire',()=>this.open(this.c.activeMapId));
    this.philosophy=button('new-map','map-philosophy','Philosophy',()=>this.open(this.c.activeMapId,'philosophy'));
    this.source=button('reference-edit','source-questionnaire','Questionnaire results',()=>this.open(this.c.participation.mapId,'results',true));
    this.sourcePhilosophy=button('reference-edit','source-philosophy','Philosophy',()=>this.open(this.c.participation.mapId,'philosophy',true));
    this.draftHome=qEl('section','','questionnaire-draft-home');this.draftHome.hidden=true;
    this.draftHome.append(qEl('h2','Questionnaire draft'),qEl('p','Choose Resume questionnaire to finish building this map.'));
    document.querySelector('#editor-main .workspace-header').after(this.draftHome);
    this.dialog=qEl('dialog','','questionnaire-dialog');this.dialog.id='questionnaire-dialog';
    this.dialog.setAttribute('aria-labelledby','questionnaire-heading');document.body.append(this.dialog);
    this.dialog.addEventListener('close',()=>{if(!this.dialog.open){this.session=null;this.dialog.replaceChildren();}});
    this.dialog.addEventListener('cancel',event=>{event.preventDefault();this.dismiss();});
    this.dialog.addEventListener('input',()=>{if(this.session)this.session.dirty=true;});
    this.dialog.addEventListener('change',()=>{if(this.session)this.session.dirty=true;});
    window.addEventListener('beforeunload',event=>{if(this.session?.dirty&&!this.c.account?.spaces?.leaving){event.preventDefault();event.returnValue='';}});
  }
  editable(map){return this.c.canEditMap(map)&&!this.c.account?.facilitator?.context;}
  readable(map){return !!map&&!map.deletedAt&&!map.unavailable&&(!this.c.accountMode||this.c.account?.actor&&(map.ownerId===this.c.account.actor.id||map.visibility==='shared'));}
  refresh(){
    const c=this.c,map=c.activeMap(),source=c.participation.source(),draft=map?.questionnaire?.status==='draft';
    const space=c.account?.community;
    this.start.hidden=!this.editable(map)||!(map?.questionnaire||canStartQuestionnaire(map)&&(!space||communityQuestionnaireOffered(space)));
    this.start.textContent=draft?'Resume questionnaire':map?.questionnaire?'Questionnaire results':'Start questionnaire';
    this.philosophy.hidden=!map?.philosophyNodes||!this.readable(map);
    this.source.hidden=!this.readable(source)||source.questionnaire?.status!=='submitted';
    this.sourcePhilosophy.hidden=!this.readable(source)||!source.philosophyNodes;
    const lockDraft=c.mode==='individual'&&draft;
    this.draftHome.hidden=!lockDraft;
    qById('editor-main').classList.toggle('questionnaire-draft-active',!!lockDraft);
    const s=this.session;
    if(s){
      const current=c.workspace.maps.find(m=>m.id===s.mapId);
      if(!this.readable(current)||s.actor!==(c.account?.actor?.id||null)||!s.readOnly&&!this.editable(current)||
        current.questionnaire&&current.questionnaire.version!==s.definition?.version)this.close();
      else if(s.readOnly&&s.baseline!==stableJSON(current)){
        const focus=document.activeElement?.id,top=this.content.scrollTop,outer=this.dialog.scrollTop;
        s.baseline=stableJSON(current);this.render();
        this.content.scrollTop=top;this.dialog.scrollTop=outer;
        const previous=qById(focus);
        (this.dialog.contains(previous)?previous:this.heading).focus({preventScroll:true});
      }
    }
  }
  configureCreate(){
    if(this.c.renameMap)return;
    const select=qById('map-start-input'),pilot=select.querySelector('option[value="questionnaire"]');
    if(!pilot)return;
    const enabled=qById('map-type-input').value==='personal'&&!this.c.account?.facilitator?.context;
    if(!enabled&&select.value==='questionnaire')select.value='';
    pilot.disabled=!enabled;pilot.hidden=!enabled;
    const chosen=select.value==='questionnaire';
    qById('confirm-map').textContent=chosen?'Continue to questionnaire':'Create map';
    const guide=`${qCoreCount} core statements and ${qOptionalCount} optional ones. Skip any or save a draft. `+(this.c.fileMode
      ?'Submitting downloads your workspace. Your map starts private in the file. You can share it there later.'
      :'Submitting creates a private map. You choose whether to share it later.');
    qById('map-start-group').querySelector('.field-help').textContent=chosen?guide:select.value?'Copying retains the source attribution and records no co-signs.':'Start with the three main frames. You can add your own nodes.';
  }
  open(mapId,page=null,readOnly=false,itemId=null){
    const c=this.c;
    if(!readOnly&&!c.collectWork())return;
    const map=c.workspace.maps.find(m=>m.id===mapId);
    if(!this.readable(map)||!readOnly&&!this.editable(map))return;
    const dest=page||(map.questionnaire?.status==='submitted'?'results':'intake');
    if(dest==='intake'&&(readOnly||!canStartQuestionnaire(map)&&map.questionnaire?.status!=='draft'))return;
    // Start a real private draft before collecting any answers. An organizer
    // can stop new starts while this member is still writing.
    if(dest==='intake'&&c.account?.community&&!map.questionnaire)
      return c.showMapDialog(false,{questionnaire:true,startOnMapId:map.id});
    if(dest==='philosophy'&&!map.philosophyNodes||['results','answer','skipped'].includes(dest)&&map.questionnaire?.status!=='submitted')return;
    const opener=document.activeElement?.closest('[data-outline-node]')?.dataset.outlineNode;
    // Only a new intake gets the default. A copied Philosophy section can
    // legitimately exist without a questionnaire or scoring identity.
    const definition=map.questionnaire?findQuestionnaire(map.questionnaire.version):dest==='intake'?qPilot:null;
    if(map.questionnaire&&!definition)return c.message('This questionnaire version is unavailable.');
    this.session={mapId,definition,actor:c.account?.actor?.id||null,readOnly,page:dest,itemId,opener,baseline:stableJSON(map),dirty:false};
    this.render();if(!this.dialog.open)this.dialog.showModal();
    this.heading.focus();
  }
  editAnswer(mapId,itemId){this.open(mapId,'answer',false,itemId);}
  map(){return this.c.workspace.maps.find(m=>m.id===this.session?.mapId);}
  close(){
    const s=this.session,map=this.map();
    if(this.dialog.open)this.dialog.close();this.session=null;this.dialog.replaceChildren();
    if(s?.revealOnClose&&this.c.mode==='individual'&&this.c.activeMapId===s.mapId&&this.editable(map)&&map.questionnaire?.status==='submitted')this.c.editor.revealFirstTier();
    // New maps have no persistent opener. Saving an answer can also replace
    // the original Outline button before the browser restores dialog focus.
    if(s&&document.activeElement===document.body&&this.c.activeMapId===s.mapId){
      const answer=s.opener&&document.querySelector('#outline-map [data-outline-node="'+CSS.escape(s.opener)+'"] [data-outline-action="answer"]');
      (answer?.getClientRects().length?answer:this.start).focus();
    }
  }
  dismiss(){if(!this.session?.busy&&(!this.session?.dirty||confirm('Discard the changes since your last save?')))this.close();}
  navigate(page,itemId=null,focusId=null){
    this.session.page=page;this.session.itemId=itemId;this.session.dirty=false;this.render();
    (focusId&&qById(focusId)||this.heading).focus();
  }
  render(){
    const s=this.session,map=this.map();
    if(!s||!map)return;
    this.dialog.dataset.readOnly=String(s.readOnly);this.dialog.replaceChildren();
    const head=qEl('div','','questionnaire-header'),titles=qEl('div');
    this.heading=qEl('h2');this.heading.id='questionnaire-heading';this.heading.tabIndex=-1;
    const space=this.c.account?.community;
    const mapName=qEl('p',space?communityMapAudience(space,map)+' · '+map.name:map.name,'questionnaire-map-name');mapName.id='questionnaire-map-name';
    this.dialog.setAttribute('aria-describedby',mapName.id);
    titles.append(mapName,this.heading);
    head.append(titles,qButton('Close',()=>this.dismiss(),'questionnaire-dismiss'));
    this.content=qEl('div','','questionnaire-content');this.actions=qEl('div','','questionnaire-actions');
    if(s.readOnly){
      this.content.tabIndex=0;this.content.id='questionnaire-reading';
      this.content.setAttribute('role','region');this.content.setAttribute('aria-labelledby',this.heading.id);
    }
    this.alert=qEl('p','','questionnaire-error');this.alert.setAttribute('role','alert');
    this.dialog.append(head,this.content,this.alert,this.actions);
    if(s.page==='intake')this.intake(map);
    if(s.page==='results')this.results(map);
    if(s.page==='skipped')this.skipped(map);
    if(s.page==='answer')this.answerEditor(map);
    if(s.page==='philosophy')this.philosophySection(map);
    if(s.page==='wording')this.philosophyEditor(map);
  }
  row(item,answer){
    const row=qEl('fieldset','','questionnaire-row');
    const statement=qEl('p',item.statement,'questionnaire-statement'),prompt=qEl('p',qPrompts[item.frame],'field-help');
    statement.id='questionnaire-statement-'+item.id;prompt.id='questionnaire-prompt-'+item.id;
    row.append(qEl('legend','Question '+item.id+' · '+qFrames[item.frame]),qEl('small',item.topic),statement,prompt,qRating(item,answer,this.session.definition.ratingLabels));
    const notes=qEl('details'),toggle=qItemControl(qEl('summary','Add a note'),'Add a note',item);
    toggle.setAttribute('aria-describedby',statement.id);notes.open=!!answer?.note;notes.append(toggle,qNote(item,answer));
    row.append(notes);return row;
  }
  questions(items,answers,missing){
    // Reach the save controls without tabbing through every unanswered item.
    const jump=qButton('Skip to save options',()=>this.actions.firstElementChild.focus(),'questionnaire-jump');
    this.content.prepend(jump);
    const coreCount=items.filter(item=>item.core).length,optionalCount=items.length-coreCount;
    const progress=qEl('p','','questionnaire-progress');
    progress.id='questionnaire-progress';progress.setAttribute('role','status');progress.setAttribute('aria-atomic','true');
    this.dialog.querySelector('.questionnaire-header').append(progress);
    const core=qEl('section'),extra=qEl('details','','questionnaire-extra');
    core.append(qEl('h3','Core questions'));extra.append(qEl('summary','Additional questions ('+optionalCount+')'));
    extra.open=!coreCount;
    for(const item of items)(item.core?core:extra).append(this.row(item,answers[item.id]));
    if(coreCount)this.content.append(core);
    if(optionalCount)this.content.append(extra);
    const updateProgress=()=>{
      let coreDone=0,optionalDone=0;
      for(const item of items){
        if(!qAnswered(qReadAnswer(item.id)))continue;
        if(item.core)coreDone++;else optionalDone++;
      }
      const counts=[];
      if(coreCount)counts.push(`${coreDone}/${coreCount} core`);
      if(optionalCount)counts.push(`${optionalDone}/${optionalCount} optional`);
      const count=(this.session.page==='skipped'?'New answers ':'Answered ')+counts.join(' · ');
      if(progress.textContent!==count)progress.textContent=count;
      if((coreDone||optionalDone)&&this.alert.textContent===missing){
        this.alert.textContent='';this.actions.before(this.alert);
      }
    };
    this.content.addEventListener('input',updateProgress);
    updateProgress();
  }
  missingAnswer(message){
    // An alert below a long, magnified form is far from the first field.
    // Keep it with that field until the member supplies a rating or note.
    const first=this.content.querySelector('.questionnaire-field');
    first.before(this.alert);this.alert.textContent=message;
    first.querySelector('select').focus();
    this.alert.scrollIntoView({block:'nearest'});
  }
  intake(map){
    const {items,version}=this.session.definition;
    this.heading.textContent='Worldview questionnaire';
    const saveHelp=this.c.fileMode
      ?'Save draft or submit to download your workspace. Keep the file private.'
      :'Save a draft or submit to build your private map. You can answer skipped questions later.';
    this.content.append(qEl('p','Rate 1–5, write a note or skip. '+saveHelp,'questionnaire-intro'));
    const missing='Enter at least one rating or note before submitting, or save a draft.';
    this.questions(items,questionnaireAnswers(map),missing);
    this.content.append(qEl('p','Each answer creates one editable node. Six statements contribute to the U.S. pilot compass. Open Questionnaire results to revise answers or return to skipped questions.','field-help'));
    const save=submit=>{
      const entries=Object.fromEntries(items.map(({id})=>[id,qReadAnswer(id)]));
      if(submit&&!Object.values(entries).some(qAnswered)){this.missingAnswer(missing);return;}
      this.write([submit?'submit':'draft',entries],candidate=>{
        if(!candidate.questionnaire)startQuestionnaire(candidate,version);
        (submit?submitQuestionnaire:saveQuestionnaireDraft)(candidate,entries);
      },()=>{if(submit){this.session.revealOnClose=true;this.navigate('results');}else{this.close();this.c.message(this.c.fileMode?'Draft downloaded. Open the workspace file to resume.':'Questionnaire draft saved.');}});
    };
    const primary=qButton('Submit questionnaire',()=>save(true),'questionnaire-submit');primary.className='primary';
    this.actions.append(qButton('Save draft',()=>save(false),'questionnaire-save-draft'),primary);
  }
  audience(map){
    const space=this.c.account?.community;
    const text=space?(map.visibility==='shared'?'Members of '+space.name+' can see your answers, notes and any Compass changes as soon as you save.':'Only you can see these answers in '+space.name+'.'):
      this.c.fileMode?'Anyone with the downloaded file can read your answers and notes.':
      map.visibility==='shared'?'Shared with beta participants. They can read your ratings and notes as soon as you save.':'Your map stays private.';
    const notice=qEl('p',text,'questionnaire-audience');notice.id='questionnaire-audience';this.content.append(notice);
  }
  skipped(map){
    const answers=questionnaireAnswers(map),items=this.session.definition.items.filter(item=>!answers[item.id]);
    if(this.session.readOnly||!items.length){this.navigate('results');return;}
    this.heading.textContent='Skipped questions';
    this.content.append(qEl('p','Give a rating or write a note. Each answer adds a node. Leave the rest for later.','questionnaire-intro'));
    this.audience(map);
    const missing='Enter at least one rating or note to add an answer.';
    this.questions(items,answers,missing);
    const cancel=qButton('Cancel',()=>{
      if(this.session.dirty&&!confirm('Discard your new answers?'))return;
      this.navigate('results',null,'questionnaire-skipped');
    },'questionnaire-skipped-cancel');
    const save=qButton(this.c.fileMode?'Add and download':map.visibility==='shared'?'Add shared answers':'Add answers',()=>{
      const entries={};
      for(const item of items){
        const answer=qReadAnswer(item.id);
        if(qAnswered(answer))entries[item.id]=answer;
      }
      const total=Object.keys(entries).length;
      if(!total){this.missingAnswer(missing);return;}
      this.write(['add',entries],candidate=>addQuestionnaireAnswers(candidate,entries),()=>{
        this.navigate('results');
        const saved=qEl('p',total===1?'Added one answer to your map.':`Added ${total} answers to your map.`,'questionnaire-added');
        saved.setAttribute('role','status');this.content.prepend(saved);
      });
    },'questionnaire-add-answers');
    save.setAttribute('aria-describedby','questionnaire-audience');save.className='primary';this.actions.append(cancel,save);
  }
  nextSteps(map){
    const first=map.nodes.find(node=>node.questionnaireItem);
    const philosophy=map.philosophyNodes.some(node=>node.questionnaireItem);
    const next=qEl('section','','questionnaire-next');
    const space=this.c.account?.community;
    const state=space?(map.visibility==='shared'?'Your map is shared with '+space.name+'.':'Your answers and results are private.'):
      this.c.fileMode?'Keep the downloaded workspace file safe. Anyone with it can read your answers.':map.visibility==='shared'?'Your map is shared with beta participants.':this.c.accountMode?'Your map is private. To share it later, open Map settings.':'Your map is private. You can share it later.';
    const edit=first?'Open a node to edit it.'+(philosophy?' Your Philosophy answers are in a separate section.':''):'Your answers are in Philosophy. Edit them there or add ideas to your map.';
    next.append(qEl('h3','Your map is ready'),qEl('p',state+' '+edit));
    const view=qButton('View my map',()=>{
      this.close();
      this.c.presentation?.revealMapNode(first?.id||map.nodes[0].id);
    },'questionnaire-view-map');
    const actions=qEl('div','','questionnaire-next-actions');
    actions.append(view);
    if(philosophy){
      const beliefs=qButton('Open Philosophy',()=>this.navigate('philosophy'),'questionnaire-view-philosophy');
      if(first)actions.append(beliefs);else actions.prepend(beliefs);
    }
    actions.firstElementChild.className='primary';
    next.append(actions);this.content.append(next);
  }
  answerButton(item,heading){
    heading.id='questionnaire-answer-'+item.id;
    const label='Change my answer',change=qButton(label,()=>{
      this.session.returnPage=this.session.page;this.navigate('answer',item.id);
    },'questionnaire-change-'+item.id);
    change.setAttribute('aria-describedby',heading.id);
    return qItemControl(change,label,item);
  }
  communitySharing(map){
    const account=this.c.account,space=account.community,s=this.session,shared=map.visibility==='shared';
    const privacy=qEl('section','','questionnaire-privacy');
    const explanation=qEl('p',shared?
      'Making this private removes your map and answers from shared views and the community Compass. Members keep independent copies.':
      'Sharing lets current and future members of '+space.name+' see your map, answers, notes and any Compass point. They can keep independent copies.','questionnaire-intro');
    explanation.id='questionnaire-share-details';
    // Always use the same separate, revision-checked confirmation as the
    // community Library. A visibility change is never part of an answer save.
    const after=()=>{
      if(this.session!==s)return;
      s.baseline=stableJSON(this.map());
      this.navigate('results',null,'questionnaire-share');
    };
    const run=async action=>{
      s.busy=true;this.content.inert=true;
      try{await action();}
      catch(error){if(this.session===s)this.alert.textContent=error.message;}
      finally{if(this.session===s){s.busy=false;this.content.inert=false;}}
    };
    const button=communityShareAction(account,map,{after,panel:shared?{run}:null});
    button.id='questionnaire-share';button.setAttribute('aria-describedby',explanation.id);
    privacy.append(qEl('h3',communityMapAudience(space,map)),explanation,button);
    this.content.append(privacy);
  }
  results(map){
    this.heading.textContent='Questionnaire results';
    const {items,version,scoring}=this.session.definition;
    const answers=questionnaireAnswers(map),shared=map.visibility==='shared';
    if(!this.session.readOnly&&this.session.revealOnClose&&this.c.activeMapId===map.id&&this.c.mode==='individual')this.nextSteps(map);
    const remaining=items.length-Object.keys(answers).length;
    if(!this.session.readOnly&&remaining)this.content.append(qButton(`Answer skipped questions (${remaining})`,()=>this.navigate('skipped'),'questionnaire-skipped'));
    if(scoring){
      const score=scoreQuestionnaire(answers,version),{x,y}=scoring.axes;
      this.content.append(qEl('h3','Political compass'));
      if(score.plottable)this.content.append(compassPlot([{mapId:map.id,label:map.name,x:score.x,y:score.y}],null));
      const value=n=>n===null?'Insufficient answers':Number(n.toFixed(1)).toString();
      this.content.append(qEl('p','Economic '+value(score.x)+' ('+score.xCount+'/'+x.items.length+') · Social '+value(score.y)+' ('+score.yCount+'/'+y.items.length+')'));
      if(!score.plottable)this.content.append(qEl('p','A point appears when at least two of the three scored questions on each axis have ratings.','field-help'));
      this.content.append(qEl('p','The U.S. pilot estimates a position from six questions. The other answers describe the map in more detail.','field-help'));
    }
    if(!this.session.readOnly&&this.c.account?.community)this.communitySharing(map);
    else if(!this.session.readOnly){
      const privacy=qEl('section','','questionnaire-privacy');
      const local=this.c.fileMode;
      const explanation=qEl('div');explanation.id='questionnaire-share-details';
      if(local)explanation.append(qEl('p','Sharing lists this map on the compass inside this file when it has both scores. Anyone with the workspace file can read its contents.'));
      else{
        const signup=betaSignupNotice(this.c.account?.signup);
        const audience=(shared?'Current':'If you share, current')+' and future beta members can see your map, ratings, notes and any Compass point.';
        const copies='Copies can keep your ratings and notes even after you make the map private.';
        explanation.append(qEl('p',[signup,audience].filter(Boolean).join(' '),'questionnaire-intro'),qEl('p',shared?'Making the map private removes it from shared views. '+copies:copies,'questionnaire-intro'));
        if(!shared)explanation.append(qEl('p','When both maps are shared, only you and the other owner can read earlier messages.','questionnaire-intro'));
      }
      privacy.append(qEl('h3',local?(shared?'Shared in this file':'Private in this file'):(shared?'Shared with beta participants':'Private')),explanation);
      const shareLabel=local?(shared?'Make private in this file':'Share map and answers in this file'):(shared?'Make map and answers private':'Share map and questionnaire answers');
      const share=qButton(shareLabel,()=>this.write(['visibility',!shared],candidate=>{candidate.visibility=shared?'private':'shared';},()=>this.navigate('results')),'questionnaire-share');
      share.setAttribute('aria-describedby',explanation.id);privacy.append(share);
      this.content.append(privacy);
    }
    this.content.append(qEl('h3','Answers ('+Object.keys(answers).length+')'));
    for(const item of items){
      const answer=answers[item.id];if(!answer)continue;
      const card=qEl('article','','questionnaire-answer');
      const statement=qEl('h4',item.statement);
      card.append(qEl('small',qFrames[item.frame]+' · '+item.topic),statement,qEl('p',questionnaireRatingLabel(answer.rating,version)));
      if(answer.note)card.append(qEl('p',answer.note,'questionnaire-note'));
      if(!this.session.readOnly)card.append(this.answerButton(item,statement));
      this.content.append(card);
    }
  }
  answerEditor(map){
    const item=this.session.definition.items.find(i=>i.id===this.session.itemId),answer=item&&questionnaireAnswers(map)[item.id];
    if(!answer||this.session.readOnly){this.navigate('results');return;}
    this.heading.textContent='Change my answer';
    this.audience(map);
    this.content.append(this.row(item,answer));

    const button=qButton(!this.c.fileMode&&map.visibility==='shared'?'Save shared answer':'Save answer',()=>{
      const {rating,note}=qReadAnswer(item.id);
      this.write(['answer',item.id,rating,note],candidate=>changeQuestionnaireAnswer(candidate,item.id,rating,note),()=>{
        const page=this.session.returnPage;if(page)this.navigate(page,null,'questionnaire-change-'+item.id);else this.close();
      });
    },'questionnaire-edit-save');
    button.setAttribute('aria-describedby','questionnaire-audience');button.className='primary';this.actions.append(button);
  }
  philosophySection(map){
    this.heading.textContent='Philosophy';
    for(const node of map.philosophyNodes||[]){
      const card=qEl('article','','questionnaire-answer');card.dataset.philosophyNode=node.id;
      if(node.parent===null)card.append(qEl('small','Frame'));
      const title=qEl('h3',node.title);card.append(title);
      const summary=questionnaireNodeSummary(node,this.session.definition?.version);if(summary)card.append(qEl('p',summary));
      if(node.details)card.append(qEl('p',node.details,'questionnaire-note'));
      if(!this.session.readOnly){
        const wording=qButton(node.parent===null?'Edit frame details':'Edit wording',()=>this.navigate('wording',node.id),'questionnaire-wording-'+node.id);
        card.append(wording);
        if(node.questionnaireItem){
          const item=this.session.definition.items.find(item=>item.id===node.questionnaireItem);
          card.append(this.answerButton(item,title));
          qItemControl(wording,'Edit wording',item);wording.setAttribute('aria-describedby',title.id);
        }
      }
      this.content.append(card);
    }
  }
  philosophyEditor(map){
    const node=map.philosophyNodes.find(n=>n.id===this.session.itemId);
    if(!node||this.session.readOnly){this.navigate('philosophy');return;}
    this.heading.textContent=node.parent===null?'Edit Philosophy frame':'Edit Philosophy node';
    if(node.questionnaireItem||this.c.account?.community)this.audience(map);
    const title=qEl('input'),summary=qEl('textarea'),details=qEl('textarea');
    title.value=node.title;title.maxLength=500;summary.value=node.summary;details.value=node.details;
    summary.rows=3;details.rows=5;summary.maxLength=10000;details.maxLength=10000;
    if(node.parent!==null)this.content.append(qField('Title',title,'philosophy-title'));
    this.content.append(qField('Description',summary,'philosophy-summary'),qField('Details',details,'philosophy-details'));
    const save=qButton('Save wording',()=>{
      if(!title.value.trim()){this.alert.textContent='Enter a node title.';title.focus();return;}
      const values={title:title.value.trim(),summary:summary.value.trim(),details:details.value};
      this.write(['wording',node.id,values],candidate=>Object.assign(candidate.philosophyNodes.find(n=>n.id===node.id),values),()=>this.navigate('philosophy',null,'questionnaire-wording-'+node.id));
    },'philosophy-save');
    if(node.questionnaireItem||this.c.account?.community)save.setAttribute('aria-describedby','questionnaire-audience');
    this.actions.append(save);
  }
  async write(intent,mutate,done){
    const c=this.c,s=this.session;
    if(!s||s.busy||s.readOnly||!this.editable(this.map()))return;
    const trigger=this.dialog.ownerDocument?.activeElement;
    if(this.alert.parentElement===this.content)this.actions.before(this.alert);
    s.busy=true;this.dialog.setAttribute('aria-busy','true');this.content.inert=true;this.actions.inert=true;this.alert.textContent='Saving…';
    const key=stableJSON(intent);
    const prepare=workspace=>{
      const current=workspace.maps.find(m=>m.id===s.mapId);
      if(this.session!==s||!this.editable(current)||s.actor!==(c.account?.actor?.id||null))throw Error('This map is no longer available for editing.');
      const fingerprint=stableJSON(current);
      if(s.attempt?.fingerprint===fingerprint){
        if(s.attempt.key===key)return {workspace};
        // An earlier request succeeded although its response was lost.
        s.baseline=fingerprint;s.attempt=null;
      }
      if(fingerprint!==s.baseline)throw Error('This map changed since you opened the questionnaire. Close it and reopen the latest version before saving.');
      const next=structuredClone(workspace),map=next.maps.find(m=>m.id===s.mapId);
      mutate(map);map.revision++;map.updatedAt=new Date().toISOString();synchronizeIdeas(next,map);validateWorkspace(next);
      s.attempt={key,fingerprint:stableJSON(map)};
      return {workspace:next};
    };
    try{
      if(c.accountMode)await c.account.commitCandidate(prepare);
      else{
        let source=c.workspace;
        if(!c.fileMode){
          if(!c.cloudLoaded)throw Error('Reopen the saved workspace before saving this questionnaire.');
          if(s.attempt){
            const read=await fetch('/api/workspace',{cache:'no-store'}),latest=await read.json();
            if(!read.ok)throw Error(latest.error||'Could not check the previous save.');
            if(latest.revision!==c.serverRevision){
              const saved=latest.workspace?.maps?.find(m=>m.id===s.mapId);
              if(stableJSON(saved)!==s.attempt.fingerprint)throw Error('The stored workspace changed. Reopen it before saving again.');
              source=validateWorkspace(latest.workspace);c.serverRevision=latest.revision;
            }
          }
        }
        const {workspace}=prepare(source);
        if(!c.fileMode&&workspace!==source){
          const response=await fetch('/api/workspace',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({workspace,expectedRevision:c.serverRevision})});
          const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save the questionnaire.');
          c.serverRevision=result.revision;
        }
        c.workspace=workspace;if(c.activeMap())c.loadMap(c.activeMapId);c.populateMaps();c.workspaceDirty=c.fileMode;c.status();
        if(c.fileMode)c.download();
      }
      if(this.session!==s)return;
      s.baseline=stableJSON(this.map());s.dirty=false;s.attempt=null;
      this.refresh();c.presentation?.refresh?.();done();
    }catch(error){
      // A dropped response can follow a successful write. Keep the form and
      // the previous attempt so the next save checks what reached the map.
      if(this.session===s)this.alert.textContent=
        error.code==='WORKSPACE_UNREACHABLE'&&['draft','submit','add','answer'].includes(intent[0])
          ?'We couldn’t confirm the save. Your answers are still here. Check your connection and try again.'
          :error.message;
    }
    finally{
      s.busy=false;this.dialog.removeAttribute('aria-busy');
      if(this.session){
        this.content.inert=false;this.actions.inert=false;
        if(this.session===s&&this.alert.textContent&&trigger?.isConnected&&this.dialog.contains(trigger))trigger.focus();
      }
    }
  }
}
