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
import {accountKey,stableJSON} from './account-model.mjs';
import {peopleToThinkWith,PeopleFeed} from './people-to-think-with.mjs';
import {synchronizeIdeas} from './adoption.mjs';
import {validateWorkspace} from './workspace.mjs';
import {PILOT_VERSION,findQuestionnaire,offeredQuestionnaires,questionnaireTitle} from './questionnaire-catalog.mjs';
import {questionnaireNodeSummary,questionnaireRatingLabel,canStartQuestionnaire,startQuestionnaire,saveQuestionnaireDraft,submitQuestionnaire,addQuestionnaireAnswers,questionnaireAnswers,explainQuestionnaireScore,changeQuestionnaireAnswer} from './questionnaire-model.mjs';
import {compassPlot,compassExplanation,repeatedQuestionPrompt} from './compass-ui.mjs';
import {betaSignupNotice,questionnairePrompts} from './home-ui.mjs';
import {communityMapAudience,communityQuestionnaireOffered,communityShareAction} from './community-sharing-ui.mjs';

const qFrames={status:'Status Quo',action:'Transformative Action',goal:'Goal State',philosophy:'Philosophy'};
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
    // Importance is an optional preference for this tab. Never serialize it
    // into answers, map nodes, scores or a participant's shared profile.
    this.priorities=new Map();
    if(globalThis.HARMONIOUS_ACCOUNTS===true)this.feed=new PeopleFeed(this);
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
    // A reflection is never a map edit or a draft. It belongs only to the
    // currently rendered result and has no save or navigation side effects.
    const changed=event=>{
      if(this.session&&event.target.id!=='questionnaire-version'&&!event.target.closest('#compass-reflection,.questionnaire-important'))this.session.dirty=true;
    };
    this.dialog.addEventListener('input',changed);
    this.dialog.addEventListener('change',changed);
    window.addEventListener('pagehide',()=>this.clearReflection());
    window.addEventListener('beforeunload',event=>{
      if((this.session?.dirty||this.session?.stopBack&&this.important().size)&&!this.c.account?.spaces?.leaving){
        event.preventDefault();event.returnValue='';
      }
    });
  }
  editable(map){return this.c.canEditMap(map)&&!this.c.account?.facilitator?.context;}
  readable(map){return !!map&&!map.deletedAt&&!map.unavailable&&(!this.c.accountMode||this.c.guest&&this.c.canEditMap(map)||this.c.account?.actor&&(map.ownerId===this.c.account.actor.id||map.visibility==='shared'));}
  canSuggest(){
    const a=this.c.account;
    return !!a?.actor&&!a.facilitator?.context&&(!a.community||
      a.spaces?.testSpaces&&a.community.membershipId===a.actor.id);
  }
  personal(){
    return !this.session.readOnly&&(this.c.guest||this.canSuggest());
  }
  important(id=this.session.mapId,version=this.session.definition.version){
    const key=JSON.stringify([id,version]);
    if(!this.priorities.has(key))this.priorities.set(key,new Set());
    return this.priorities.get(key);
  }
  transferImportance(map,destination){
    if(map.questionnaire){
      const version=map.questionnaire.version;
      for(const id of this.important(map.id,version))this.important(destination,version).add(id);
    }
  }
  relatedMaps(map){
    return this.c.workspace.maps.filter(other=>other.ownerId!==map.ownerId&&
      this.readable(other)&&other.visibility==='shared'&&other.questionnaire?.status==='submitted'&&
      other.questionnaire.version===map.questionnaire.version);
  }
  suggestionKey(map){
    if(!this.personal()||this.c.guest)return '';
    return JSON.stringify(this.suggestionSources(this.relatedMaps(map)));
  }
  suggestionSources(maps){
    return maps.map(m=>[m.id,m.revision,this.c.account.revisions[accountKey('map',m.id)],this.c.library.name(m)]);
  }
  async openSuggestion(other,node){
    const c=this.c,a=c.account,original=this.map();
    if(!a?.actor||!original||!this.personal()||this.session.busy)return;
    this.close();
    if(!await a.refreshForNavigation())return c.message('Could not check shared maps. Please try again.');
    this.followSuggestion(original,other,node);
  }
  // Always called after a fresh workspace read. Both ends of the suggestion
  // must still describe the answers the reader saw before opening the idea.
  followSuggestion(original,other,node,origin){
    const c=this.c,a=c.account;
    const map=c.workspace.maps.find(m=>m.id===original.id&&m.ownerId===a.actor?.id);
    const current=map?.questionnaire?.status==='submitted'&&this.editable(map)&&
      this.canSuggest()&&!a.spaces?.leaving&&this.relatedMaps(map).find(m=>m.id===other.id);
    if(!current||stableJSON(map)!==stableJSON(original)||stableJSON(current)!==stableJSON(other)){
      c.message('This suggestion changed or is no longer available. Reopen People to think with to see current suggestions.');
      return;
    }
    const philosophy=current.philosophyNodes?.some(n=>n.id===node.id);
    if(!c.library.openSource(current.id,philosophy?null:node.id,origin)||!philosophy)return;
    this.open(current.id,'philosophy',true);
    const card=this.content.querySelector('[data-philosophy-node="'+CSS.escape(node.id)+'"]');
    if(card){card.tabIndex=-1;card.focus();card.scrollIntoView({block:'center'});}
  }
  refresh(){
    const c=this.c,map=c.activeMap(),source=c.participation.source(),draft=map?.questionnaire?.status==='draft';
    this.feed?.sync();
    const space=c.account?.community;
    this.start.hidden=!this.editable(map)||!(map?.questionnaire||canStartQuestionnaire(map)&&(space?communityQuestionnaireOffered(space):offeredQuestionnaires().length));
    this.start.textContent=draft?'Resume questionnaire':map?.questionnaire?'Questionnaire results':'Start questionnaire';
    this.philosophy.hidden=!map?.philosophyNodes||!this.readable(map);
    this.source.hidden=!this.readable(source)||source.questionnaire?.status!=='submitted';
    this.sourcePhilosophy.hidden=!this.readable(source)||!source.philosophyNodes;
    const lockDraft=c.mode==='individual'&&draft;
    this.draftHome.hidden=!lockDraft;
    qById('editor-main').classList.toggle('questionnaire-draft-active',!!lockDraft);
    // Put Resume next to the explanation on the guest's pause screen. The
    // same button belongs in the map toolbar once there is a map to edit.
    const paused=!!(lockDraft&&c.guest?.fromQuestionnaire);
    if(paused!==this.draftHome.contains(this.start)){
      this.draftHome.querySelector('h2').textContent=paused?'Questionnaire paused':'Questionnaire draft';
      this.draftHome.querySelector('p').textContent=paused?
        'Your answers and priority marks are here until you reload or close this tab.':
        'Choose Resume questionnaire to finish building this map.';
      this.start.classList.toggle('primary',paused);
      if(paused)this.draftHome.append(this.start);
      else this.philosophy.before(this.start);
    }
    const s=this.session;
    if(s){
      const current=c.workspace.maps.find(m=>m.id===s.mapId);
      if(!this.readable(current)||s.actor!==(c.account?.actor?.id||null)||s.space!==(space?.id||null)||!s.readOnly&&!this.editable(current)||
        current.questionnaire&&current.questionnaire.version!==s.definition?.version)this.close();
      else if((s.readOnly||s.page==='results'&&!s.busy)&&(s.baseline!==stableJSON(current)||
        s.page==='results'&&s.suggestions!==this.suggestionKey(current))){
        const focus=document.activeElement?.id,top=this.content.scrollTop,outer=this.dialog.scrollTop;
        const calculation=this.content.querySelector('.compass-explanation')?.open;
        s.baseline=stableJSON(current);this.render();
        const details=this.content.querySelector('.compass-explanation');
        if(calculation&&details)details.open=true;
        this.content.scrollTop=top;this.dialog.scrollTop=outer;
        const previous=qById(focus);
        (this.dialog.contains(previous)?previous:this.heading).focus({preventScroll:true});
      }
    }
  }
  open(mapId,page=null,readOnly=false,itemId=null,version){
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
    // Only a new, empty personal map gets a choice. A copied Philosophy
    // section can legitimately exist without a questionnaire.
    const choices=dest==='intake'&&!map.questionnaire?offeredQuestionnaires():[];
    const definition=map.questionnaire?findQuestionnaire(map.questionnaire.version):
      version===undefined?choices[0]:choices.find(form=>form.version===version);
    if((map.questionnaire||dest==='intake')&&(!definition||version!==undefined&&definition.version!==version))
      return c.message('This questionnaire version is unavailable.');
    this.session={mapId,definition,choices:version===undefined?choices:[],actor:c.account?.actor?.id||null,space:c.account?.community?.id||null,
      readOnly,page:dest,itemId,opener,baseline:stableJSON(map),dirty:false};
    if(dest==='intake'&&c.guest?.fromQuestionnaire){
      this.session.guestEntry=c.guest;
      this.session.stopBack=c.guest.watchBack(()=>this.dismiss());
    }
    this.render();if(!this.dialog.open)this.dialog.showModal();
    this.heading.focus();
  }
  editAnswer(mapId,itemId){this.open(mapId,'answer',false,itemId);}
  map(){return this.c.workspace.maps.find(m=>m.id===this.session?.mapId);}
  close(){
    const s=this.session,map=this.map();
    s?.stopBack?.();
    s?.exit?.remove();
    this.clearReflection();
    if(this.dialog.open)this.dialog.close();this.session=null;this.dialog.replaceChildren();
    // Release the detached form and its save callbacks, including any guest
    // notes and draft snapshot, as soon as this questionnaire closes.
    this.heading=this.content=this.actions=this.alert=null;
    if(s?.revealOnClose&&this.c.mode==='individual'&&this.c.activeMapId===s.mapId&&this.editable(map)&&map.questionnaire?.status==='submitted')this.c.editor.revealFirstTier();
    // New maps have no persistent opener. Saving an answer can also replace
    // the original Outline button before the browser restores dialog focus.
    if(s&&document.activeElement===document.body&&this.c.activeMapId===s.mapId){
      const answer=s.opener&&document.querySelector('#outline-map [data-outline-node="'+CSS.escape(s.opener)+'"] [data-outline-action="answer"]');
      (answer?.getClientRects().length?answer:this.start).focus();
    }
  }
  dismiss(){
    const s=this.session;
    if(!s||s.busy||s.exit)return;
    if(!s.guestEntry||s.page!=='intake'){
      if(!s.dirty||confirm('Discard the changes since your last save?'))this.close();
      return;
    }
    const discard=()=>{this.close();s.guestEntry.returnHome();};
    if(!s.dirty&&!this.important().size&&!this.map().questionnaire)return discard();

    const exit=qEl('dialog');s.exit=exit;exit.id='guest-exit-dialog';
    const title=qEl('h2','Leave the questionnaire?'),help=qEl('p',
      'Pause to keep your work in this tab. Discarding deletes your ratings, notes and priority marks, including any paused draft.');
    title.id='guest-exit-title';help.id='guest-exit-help';
    exit.setAttribute('aria-labelledby',title.id);exit.setAttribute('aria-describedby',help.id);
    const keep=()=>{exit.close();exit.remove();s.exit=null;};
    const stay=qButton('Keep answering',keep);stay.className='primary';
    exit.append(title,help,stay,
      qButton('Pause in this tab',()=>{keep();s.pause();}),
      qButton('Discard and go home',()=>{keep();discard();}));
    exit.oncancel=event=>{event.preventDefault();keep();};
    document.body.append(exit);exit.showModal();
  }
  navigate(page,itemId=null,focusId=null){
    if(page!=='intake'&&this.session.stopBack){
      this.session.stopBack();this.session.stopBack=null;
    }
    this.session.page=page;this.session.itemId=itemId;this.session.dirty=false;this.render();
    (focusId&&qById(focusId)||this.heading).focus();
  }
  render(){
    const s=this.session,map=this.map();
    if(!s||!map)return;
    this.clearReflection();
    this.dialog.dataset.readOnly=String(s.readOnly);this.dialog.replaceChildren();
    const guestIntake=s.guestEntry&&s.page==='intake';
    this.dialog.classList.toggle('guest-entry',!!s.guestEntry);
    this.dialog.classList.toggle('guest-intake',!!guestIntake);
    const head=qEl('div','','questionnaire-header'),titles=qEl('div');
    this.heading=qEl('h2');this.heading.id='questionnaire-heading';this.heading.tabIndex=-1;
    const space=this.c.account?.community;
    const mapName=qEl('p',space?communityMapAudience(space,map)+' · '+map.name:map.name,'questionnaire-map-name');mapName.id='questionnaire-map-name';
    if(guestIntake)mapName.textContent='Guest · This tab only';
    this.dialog.setAttribute('aria-describedby',mapName.id);
    titles.append(mapName,this.heading);
    head.append(titles,qButton(guestIntake?'Back to home':'Close',()=>this.dismiss(),'questionnaire-dismiss'));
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
    if(guestIntake)for(const field of this.content.querySelectorAll('input, select, textarea'))field.setAttribute('autocomplete','off');
  }
  row(item,answer,explainImportance=true){
    const row=qEl('fieldset','','questionnaire-row');
    const statement=qEl('p',item.statement,'questionnaire-statement'),prompt=qEl('p',questionnairePrompts[item.frame],'field-help');
    statement.id='questionnaire-statement-'+item.id;prompt.id='questionnaire-prompt-'+item.id;
    row.append(qEl('legend','Question '+item.id+' · '+qFrames[item.frame]),qEl('small',item.topic),statement,prompt,qRating(item,answer,this.session.definition.ratingLabels));
    const notes=qEl('details'),toggle=qItemControl(qEl('summary','Add a note'),'Add a note',item);
    toggle.setAttribute('aria-describedby',statement.id);notes.open=!!answer?.note;notes.append(toggle,qNote(item,answer));
    if(this.personal()){
      const important=this.important(),label=qEl('label','','questionnaire-important'),check=qEl('input');
      check.type='checkbox';check.id='questionnaire-important-'+item.id;check.checked=important.has(item.id);
      const priorityLabel='Priority issue';
      qItemControl(check,priorityLabel,item);
      check.setAttribute('aria-describedby','questionnaire-importance-help');
      check.onchange=()=>check.checked?important.add(item.id):important.delete(item.id);
      label.append(check,priorityLabel);row.append(label);
      if(explainImportance){
        const help=qEl('p',(this.c.account?.community?'These private marks guide suggestions until you reload or switch spaces.':'These private marks guide suggestions in this tab.')+
          (this.session.definition.scoring?' They don’t affect your score.':''),'field-help');
        help.id='questionnaire-importance-help';row.append(help);
      }
    }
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
    const hasOptional=this.session.definition.items.some(item=>!item.core);
    core.append(qEl('h3',hasOptional?'Core questions':'Questions'));extra.append(qEl('summary','Additional questions ('+optionalCount+')'));
    extra.open=!coreCount;
    const first=items.find(item=>item.core)||items[0];
    for(const item of items)(item.core?core:extra).append(this.row(item,answers[item.id],item===first));
    if(coreCount)this.content.append(core);
    if(optionalCount)this.content.append(extra);
    const updateProgress=()=>{
      let coreDone=0,optionalDone=0;
      for(const item of items){
        if(!qAnswered(qReadAnswer(item.id)))continue;
        if(item.core)coreDone++;else optionalDone++;
      }
      const counts=[];
      if(coreCount)counts.push(`${coreDone}/${coreCount}`+(hasOptional?' core':''));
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
    const session=this.session,{items,version,description,scoring}=session.definition;
    this.heading.textContent=version===PILOT_VERSION?'Worldview questionnaire':questionnaireTitle(session.definition);
    if(session.choices.length>1){
      const select=qEl('select');
      for(const option of session.choices){
        const label=option.version===PILOT_VERSION?'U.S. pilot':questionnaireTitle(option);
        const entry=qEl('option',label);entry.value=option.version;select.append(entry);
      }
      select.value=version;
      select.onchange=()=>{
        const chosen=session.choices.find(item=>item.version===select.value);
        if(!chosen||session.attempt||session.dirty&&!confirm('Discard these unsaved answers and switch questionnaires?')){
          select.value=version;
          if(session.attempt)this.alert.textContent='Reopen the latest map to check the last save before switching questionnaires.';
          return;
        }
        session.definition=chosen;this.navigate('intake',null,'questionnaire-version');
      };
      this.content.append(qField('Choose a questionnaire',select,'questionnaire-version'));
    }
    const saveHelp=this.c.guest?'Reloading or closing this tab clears your work.':this.c.fileMode
      ?'Save draft or submit to download your workspace. Keep the file private.'
      :'Save a draft or submit to build your private map. You can answer skipped questions later.';
    // The chooser or map dialog has already introduced the selected pilot.
    // Keep the first statement visible above the actions on a small phone.
    if(session.choices.length>1||version!==PILOT_VERSION){
      const count=items.length+(items.length===1?' statement':' statements');
      this.content.append(qEl('p',description+' '+count+(scoring?'.':' · Map only, no Compass point.'),'questionnaire-intro'));
    }
    this.content.append(qEl('p','Rate 1–5, write a note or skip. '+saveHelp,'questionnaire-intro'));
    const missing='Enter at least one rating or note before submitting, or save a draft.';
    this.questions(items,questionnaireAnswers(map),missing);
    this.content.append(qEl('p','Each answer creates one editable node. Open Questionnaire results to revise answers or return to skipped questions.','field-help'));
    const save=submit=>{
      const entries=Object.fromEntries(items.map(({id})=>[id,qReadAnswer(id)]));
      if(submit&&!Object.values(entries).some(qAnswered)){this.missingAnswer(missing);return;}
      this.write([submit?'submit':'draft',entries],candidate=>{
        if(!candidate.questionnaire)startQuestionnaire(candidate,version);
        (submit?submitQuestionnaire:saveQuestionnaireDraft)(candidate,entries);
      },()=>{
        if(submit){this.session.revealOnClose=true;this.navigate('results');return;}
        this.close();
        if(session.guestEntry){
          this.c.message();this.start.focus();
          // A reopened dialog can restore focus without scrolling its opener.
          this.start.scrollIntoView({block:'nearest'});
          return;
        }
        this.c.message(this.c.guest?'Draft kept in this tab. Save to an account before leaving to keep it.':this.c.fileMode?'Draft downloaded. Open the workspace file to resume.':'Questionnaire draft saved.');
      });
    };
    const primary=qButton('Submit questionnaire',()=>save(true),'questionnaire-submit');primary.className='primary';
    session.pause=()=>save(false);
    this.actions.append(qButton(this.c.guest?'Pause in this tab':'Save draft',session.pause,'questionnaire-save-draft'),primary);
  }
  audience(map){
    const space=this.c.account?.sharingSpace;
    const changes=this.session.definition?.scoring?'answers, notes and any Compass changes':'answers and notes';
    const text=space?(map.visibility==='shared'?'Members of '+space.name+' can see your '+changes+' as soon as you save.':'Only you can see these answers in '+space.name+'.'):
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
    const space=this.c.account?.sharingSpace;
    const state=this.c.guest?'Your map is only in this tab. Save or export it before you leave.':space?(map.visibility==='shared'?'Your map is shared with '+space.name+'.':'Your answers and results are private.'):
      this.c.fileMode?'Keep the downloaded workspace file safe. Anyone with it can read your answers.':map.visibility==='shared'?'Your map is shared with beta participants.':this.c.accountMode?'Your map is private. To share it later, open Map settings.':'Your map is private. You can share it later.';
    const edit=first?'Open a node to edit it.'+(philosophy?' Your Philosophy answers are in a separate section.':''):'Your answers are in Philosophy. Edit them there or add ideas to your map.';
    next.append(qEl('h3','Your map is ready'),qEl('p',state+' '+edit));
    const view=qButton('View my map',()=>{
      this.close();
      this.c.presentation?.revealMapNode(first?.id||map.nodes[0].id);
    },'questionnaire-view-map');
    const actions=qEl('div','','questionnaire-next-actions');
    actions.append(view);
    if(this.c.guest){
      actions.append(qButton('Export outline',()=>this.c.guest.export(),'questionnaire-export'),
        qButton('Save to account',()=>{this.close();this.c.guest.authenticate();},'questionnaire-keep'));
    }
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
    const scored=s.definition.scoring;
    const privacy=qEl('section','','questionnaire-privacy');
    const explanation=qEl('p',shared?
      'Making this private removes your map and answers from shared views'+(scored?' and the community Compass':'')+'. Members keep independent copies.':
      'Sharing lets current and future members of '+space.name+' see your map, answers'+(scored?', notes and any Compass point':' and notes')+'. They can keep independent copies.','questionnaire-intro');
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
  clearReflection(){
    const reflection=this.dialog.querySelector('#compass-reflection');
    if(!reflection)return;
    for(const field of reflection.querySelectorAll('select,textarea'))field.value='';
    reflection.open=false;
  }
  reflection(score){
    // No answers leave these controls. Closing, changing or replacing a
    // result destroys its reflection, even if the next map has the same point.
    const details=qEl('details'),summary=qEl('summary','Review my point privately');
    details.id='compass-reflection';
    const select=(id,label,choices)=>{
      const field=qEl('select');field.autocomplete='off';
      for(const [value,text] of [['','Choose if you like'],...choices]){
        const option=qEl('option',text);option.value=value;field.append(option);
      }
      return qField(label,field,id);
    };
    const note=(id,label)=>{
      const area=qEl('textarea');area.rows=2;area.maxLength=2000;area.autocomplete='off';area.spellcheck=false;
      return qField(label,area,id);
    };
    const total=score.axes.x.items.length+score.axes.y.items.length;
    const coverage=score.complete?'All '+total+' ratings contributed to this point.':
      (score.xCount+score.yCount)+' of '+total+' ratings contributed. A different point is possible if you answer more questions.';
    const clear=qButton('Clear and close',()=>{this.clearReflection();summary.focus();},'compass-clear');
    details.append(summary,
      qEl('p','Optional. Your thoughts stay on this screen. Leaving or changing this result clears them. Nothing is sent or saved.','field-help'),
      qEl('p',coverage),
      select('compass-fit','How well does this point fit your views?',[
        ['closely','Very well'],['mostly','Mostly'],['partly','Only partly'],['poorly','Poorly'],['unsure','Unsure']]),
      note('compass-accurate','What feels accurate?'),
      note('compass-missing','What does the point miss?'),
      select('compass-reconsider','Did seeing the ratings behind the point change your assessment?',[
        ['yes','Yes'],['no','No'],['unsure','Unsure'],['unread','I haven’t looked yet']]),
      clear);
    this.content.append(details);
  }
  results(map){
    this.heading.textContent='Questionnaire results';
    const {items,version,scoring}=this.session.definition,title=questionnaireTitle(this.session.definition);
    const answers=questionnaireAnswers(map),shared=map.visibility==='shared';
    this.session.suggestions=this.suggestionKey(map);
    const showPeople=this.personal()&&(this.c.guest||this.relatedMaps(map).length>0);
    if(!this.session.readOnly&&this.session.revealOnClose&&this.c.activeMapId===map.id&&this.c.mode==='individual')this.nextSteps(map);
    const remaining=items.length-Object.keys(answers).length;
    if(!this.session.readOnly&&remaining)this.content.append(qButton(`Answer skipped questions (${remaining})`,()=>this.navigate('skipped'),'questionnaire-skipped'));
    if(scoring){
      const score=explainQuestionnaireScore(answers,version),{x,y}=scoring.axes;
      this.content.append(qEl('h3','Political compass'));
      if(!showPeople&&score.plottable)this.content.append(compassPlot([{mapId:map.id,label:map.name,x:score.x,y:score.y}],null));
      const value=n=>n===null?'Insufficient answers':Number(n.toFixed(1)).toString();
      this.content.append(qEl('p','Economic '+value(score.x)+' ('+score.xCount+'/'+x.items.length+') · Social '+value(score.y)+' ('+score.yCount+'/'+y.items.length+')'));
      const context=version===PILOT_VERSION?'The U.S. pilot estimates a position from six questions. The other answers describe the map in more detail.':
        title+' uses '+(x.items.length+y.items.length)+' questions to estimate a position.';
      if(!score.plottable)this.content.append(qEl('p','A point requires '+x.minimum+' economic and '+y.minimum+' social ratings. Skips and notes alone don’t count.','field-help'));
      const explanation=compassExplanation(this.session.definition,score);
      explanation.querySelector('summary').id='questionnaire-calculation';
      this.content.append(qEl('p',context,'field-help'),explanation);
      if(!this.session.readOnly&&score.plottable&&this.editable(map))this.reflection(score);
    }else this.content.append(qEl('p',title+' creates a map without a Compass point.','questionnaire-intro'));
    if(showPeople)this.content.append(peopleToThinkWith({
      map,maps:this.c.guest?null:this.relatedMaps(map),nameFor:other=>this.c.library.name(other),
      important:this.important(),onOpen:(other,node)=>this.openSuggestion(other,node)
    }));
    if(!this.session.readOnly&&this.c.account?.community)this.communitySharing(map);
    else if(!this.session.readOnly&&!this.c.guest){
      const privacy=qEl('section','','questionnaire-privacy');
      const local=this.c.fileMode;
      const explanation=qEl('div');explanation.id='questionnaire-share-details';
      const practice=this.c.account?.practice;
      if(practice)explanation.append(qEl('p','Sharing makes your map, ratings and notes visible to the fictional members of '+practice.name+'. Changes last until you reload.'));
      else if(local)explanation.append(qEl('p',(scoring?'Sharing lists this map on the compass inside this file when it has both scores. ':'Sharing lists this map inside this file. ')+'Anyone with the workspace file can read its contents.'));
      else{
        const signup=betaSignupNotice(this.c.account?.signup);
        const audience=(shared?'Current':'If you share, current')+' and future beta members can see your map, ratings'+(scoring?', notes and any Compass point.':' and notes.');
        const copies='Copies can keep your ratings and notes even after you make the map private.';
        explanation.append(qEl('p',[signup,audience].filter(Boolean).join(' '),'questionnaire-intro'),qEl('p',shared?'Making the map private removes it from shared views. '+copies:copies,'questionnaire-intro'));
        if(!shared)explanation.append(qEl('p','When both maps are shared, only you and the other owner can read earlier messages.','questionnaire-intro'));
      }
      privacy.append(qEl('h3',local?(shared?'Shared in this file':'Private in this file'):(shared?(practice?'Shared with '+practice.name:'Shared with beta participants'):'Private')),explanation);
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
      card.append(qEl('small',qFrames[item.frame]+' · '+item.topic),statement);
      const prompt=repeatedQuestionPrompt(this.session.definition,item);
      if(prompt)card.append(qEl('p',prompt,'field-help'));
      card.append(qEl('p',questionnaireRatingLabel(answer.rating,version)));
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
      const done=()=>{
        const page=this.session.returnPage;if(page)this.navigate(page,null,'questionnaire-change-'+item.id);else this.close();
      };
      if(this.personal()&&!this.session.attempt&&rating===answer.rating&&note===answer.note){done();return;}
      this.write(['answer',item.id,rating,note],candidate=>changeQuestionnaireAnswer(candidate,item.id,rating,note),done);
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
      if(this.session!==s||!this.editable(current)||s.actor!==(c.account?.actor?.id||null)||(s.space??null)!==(c.account?.community?.id||null))
        throw Error('This map is no longer available for editing.');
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
      if(c.guest)c.guest.commit(prepare);
      else if(c.accountMode)await c.account.commitCandidate(prepare);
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
      if(this.session===s){
        if(error.code==='community_busy'){
          const label=trigger?.tagName==='BUTTON'&&this.actions.contains(trigger)&&trigger.textContent;
          this.alert.textContent='This community is busy. Your changes are still here. '+
            (label?'Choose “'+label+'” again to retry.':'Wait a moment and try saving again.');
        }else if(error.code==='WORKSPACE_UNREACHABLE'&&['draft','submit','add','answer'].includes(intent[0])){
          this.alert.textContent='We couldn’t confirm the save. Your answers are still here. Check your connection and try again.';
        }else this.alert.textContent=error.message;
      }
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
