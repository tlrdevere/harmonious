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
import {PILOT_VERSION,offeredQuestionnaires,findQuestionnaire,questionnaireOffered,questionnaireTitle} from './questionnaire-catalog.mjs';
import {openMapImport,offerMapFile} from './map-file-ui.mjs';
import {canStartQuestionnaire} from './questionnaire-model.mjs';
import {presentationRoute} from './presentation-route.mjs';
import {interactionReferenceChoices} from './interaction-grammar.mjs';
import {renderCompassDiscovery} from './compass-ui.mjs';
import {comparisonPairKey,comparisonConsensus,comparisonProposalVersions} from './workspace.mjs';
import {DefinitionsUI} from './definitions-ui.mjs';
import {libraryMapOrder,libraryComparisonOrder} from './library-summary.mjs';
import {communityShareAction,communitySharingReview,communityQuestionnaireOffered,communityQuestionnaireSummary} from './community-sharing-ui.mjs';
const libUI=id=>document.getElementById(id);
const accessCheckError='Could not check access. Finish any pending changes or check your connection and try again.';
const libEl=(tag,text='',className='')=>{const el=document.createElement(tag);el.textContent=text;el.className=className;return el;};
const libButton=(text,action,className='',key=null)=>{
  const button=libEl('button',text,className);button.type='button';button.onclick=action;
  if(key)button.dataset.returnKey=key;
  return button;
};
const libByKey=(host,key)=>key&&host.querySelector('[data-return-key="'+CSS.escape(key)+'"]');

// The Library lists saved objects. Opening a canvas is always a deliberate action.
export class LibraryUI{
  constructor(controller){
    this.c=controller;this.definitions=new DefinitionsUI(controller);this.section='maps';this.home=true;this.query='';this.browsing=false;this.discoveryView='list';this.listByOwner=false;this.compassSelected=null;
    const section=libEl('section','','library-workspace');section.id='library-workspace';section.hidden=true;
    section.innerHTML='<div class="library-heading"><div><div class="eyebrow">YOUR WORKSPACE</div><h1>Map Library</h1><p>Choose where to begin, or return to a conversation.</p></div><div id="library-create" class="library-actions"></div></div><nav id="library-sections" class="library-sections" aria-label="Library sections"></nav><label for="library-search">Find in this section</label><input id="library-search" type="search" placeholder="Search by map name or person"><div id="library-results" class="library-grid"></div>';
    libUI('editor-main').before(section);
    this.resultStatus=libEl('p','','visually-hidden');
    this.resultStatus.id='library-result-status';
    this.resultStatus.setAttribute('role','status');
    libUI('library-search').setAttribute('aria-controls','library-results');
    libUI('library-search').after(this.resultStatus);
    this.sections=libUI('library-sections');
    for(const [key,label]of [['maps','My maps'],['comparisons','Comparisons & arguments'],['pods','Pods'],['definitions','Philosophy']])libUI('library-sections').append(libButton(label,()=>this.open(key),`library-section-${key}`));
    libUI('library-search').oninput=()=>{
      this.query=libUI('library-search').value.trim().toLowerCase();
      this.compassPoint=this.compassSelected=null;
      if(this.communityPairs())return this.checkComparisons();
      this.render();
    };
    this.createMapButton=libButton('Create map',()=>this.c.showMapDialog(),'primary');
    this.questionnaireButton=libButton('Choose a questionnaire',()=>this.c.account.home.choose(),'primary');
    this.questionnaireButton.id='library-questionnaire';
    this.createComparisonButton=libButton('Create comparison',async()=>{
      if(this.c.account?.community&&!await this.checkComparisons())return;
      this.createComparison();
    });
    this.exploreButton=libButton('Explore maps',()=>this.exploreSharedMaps());
    this.exploreButton.id='home-explore';
    this.exploreButton.dataset.returnKey='explore';
    this.blankButton=libButton('Start from scratch',()=>this.c.account.home.begin('blank'));
    libUI('library-create').append(this.createMapButton,this.createComparisonButton);
    const tabs=document.querySelector('.mode-tabs');tabs.prepend(libUI('discover-mode'));libUI('comparison-mode').textContent='Comparisons';
    const shell=libEl('section','','comparison-context');shell.id='comparison-context';shell.hidden=true;
    shell.setAttribute('aria-labelledby','comparison-context-title');
    shell.innerHTML='<div class="context-heading"><button id="comparison-library" type="button">← Comparisons</button><div class="comparison-context-copy"><h1 id="comparison-context-title"><span id="comparison-identity-a" class="comparison-identity" data-side="a"><strong>Choose a map</strong><small>First source</small></span><span class="comparison-between">with</span><span id="comparison-identity-b" class="comparison-identity" data-side="b"><strong>Choose a map</strong><small>Second source</small></span></h1><p id="comparison-context-question"></p></div><span id="comparison-context-state" role="status"></span><div id="comparison-view-modes" class="view-modes" role="group" aria-label="Earlier comparison views"></div></div>';
    libUI('comparison-workspace').before(shell);
    const setup=libEl('section','','comparison-map-setup');setup.id='comparison-map-setup';setup.setAttribute('aria-label','Choose comparison maps');
    this.mapFilter=libEl('input');this.mapFilter.type='search';this.mapFilter.id='comparison-map-search';this.mapFilter.placeholder='Search my maps';
    this.mapFilter.setAttribute('aria-label','Search my maps');this.mapFilter.setAttribute('aria-controls','compare-map-a');
    this.mapFilter.oninput=()=>{
      if(!this.fixedSourceId||this.c.startingComparison)return;
      this.c.populateComparisonChoices();this.c.renderComparison();
    };
    const choices=libEl('div','','comparison-map-choices');
    for(const [side,label]of [['a','First source map'],['b','Second source map']]){
      const field=libEl('div','','comparison-map-choice'),caption=libEl('label',label),select=libUI(`compare-map-${side}`);caption.htmlFor=select.id;
      const details=libEl('small','','field-help');details.id='comparison-map-details-'+side;
      select.setAttribute('aria-describedby',details.id+' comparison-map-help');
      document.querySelector(`label[for="${select.id}"]`).htmlFor=`compare-frame-${side}`;field.append(caption,select,details);choices.append(field);
    }
    const help=libEl('p','','field-help');help.id='comparison-map-help';help.setAttribute('role','status');
    this.cancelSetup=libButton('Cancel',()=>this.returnFromSetup());this.cancelSetup.id='cancel-comparison-setup';
    this.startMyMap=libButton('Create my first map',()=>this.c.showMapDialog(),'primary');
    const setupActions=libEl('div','','comparison-setup-actions');
    setupActions.append(libUI('start-comparison'),this.startMyMap,this.cancelSetup);
    setup.append(this.mapFilter,choices,setupActions,help);shell.append(setup);
    libUI('comparison-library').onclick=()=>this.showComparisons();
    const compare=libButton('Compare',()=>this.c.showMode('compare'));compare.id='compare-view-mode';libUI('comparison-view-modes').append(compare,libUI('argument-mode'));
    libUI('argument-mode').onclick=()=>this.c.argument.open();
    for(const side of ['a','b']){
      const view=libButton('View source map',async()=>{
        if(this.c.account?.community&&!await this.c.discussion.checkCommunityPair())return;
        const state=this.c.sides[side];if(state.mapId)this.openSource(state.mapId,state.nodeId);
      },'text-button');
      view.id='library-view-source-'+side;
      libUI('edit-source-'+side).after(view);
    }
    libUI('pod-explore').textContent='View source map';
    this.backSource=libButton('← Map Library',()=>this.returnFromSource());
    this.backSource.id='library-back-source';
    libUI('discover-workspace').prepend(this.backSource);
    this.backToConversation=libButton('Back to conversation',()=>{
      this.returningCitation=history.state?.citation;
      history.back();
    },'citation-back');
    this.citationAlert=libEl('p','','review-warning');this.citationAlert.setAttribute('role','alert');
    this.backToConversation.hidden=this.citationAlert.hidden=true;
    libUI('reference-detail').before(this.backToConversation,this.citationAlert);
    document.querySelector('.participation-heading h1').textContent='Shared map';
    document.querySelector('.participation-heading p').textContent='Read the source, co-sign its wording, or copy a section to adapt.';
    document.querySelector('.discovery-catalog').hidden=true;
    document.querySelector('.discovery-layout').classList.add('library-map-detail');
    this.sourceAction=libButton('Compare with my map',()=>this.compareWithMine(this.c.participation.mapId));
    this.sourceAction.dataset.returnKey='reader-compare';
    document.querySelector('.participation-subnav > div').append(this.sourceAction);
    libUI('browse-endorsements').textContent='Source map';libUI('new-reference').hidden=true;
    const podHeading=document.querySelector('#pods-workspace h1');if(podHeading)podHeading.textContent='Derived pod maps';
    const podNote=libEl('p','This prototype derives shared nodes from recorded co-signs. Pod authoring will be designed separately.','field-help');libUI('pods-workspace').prepend(libButton('← Pods in Library',()=>this.open('pods')),podNote);
  }
  resetVisit(){
    this.checkingShares=null;
    this.checkingPairs=null;
    this.sourceOrigin=this.discoveryOrigin=this.setupOrigin=null;
    this.compassVersion=this.compassSelected=this.compassPoint=this.fixedSourceId=null;
    this.section='maps';this.home=true;this.browsing=false;this.query='';
    this.discoveryView='list';this.listByOwner=false;this.returningCitation=null;
    libUI('library-search').value='';
    this.backToConversation.hidden=this.citationAlert.hidden=true;
  }
  // Keep only transient navigation state. Names and map contents are always
  // read again from the current participant's access-filtered workspace.
  captureLocation(){
    const c=this.c,kind=c.mode,active=document.activeElement;
    const place={kind,focus:active?.dataset.returnKey,elementId:active?.id,scroll:window.scrollY};
    if(kind==='library')return {...place,section:this.section,home:this.home,browsing:this.browsing,
      view:this.discoveryView,listByOwner:this.listByOwner,query:libUI('library-search').value,point:this.compassPoint,selected:this.compassSelected,compassVersion:this.compassVersion,
      answers:document.querySelector('.compass-answers')?.open,calculation:document.querySelector('.compass-detail .compass-explanation')?.open,
      offset:libUI('library-workspace').scrollTop};
    if(kind==='discover')return {...place,id:c.participation.mapId,node:c.participation.nodeId,from:this.sourceOrigin,
      offset:libUI('discover-workspace').scrollTop,citation:history.state?.citation};
    if(kind==='pods')return {...place,id:c.participation.podMapId,node:c.participation.podNodeId,
      people:[...c.participation.peopleSelection],threshold:libUI('pod-threshold').value};
    if(kind==='individual')return {...place,id:c.activeMapId,route:location.hash};
    if(kind==='compare'||kind==='argument')return {...place,route:location.hash,pair:c.activeComparisonPair};
    return place;
  }
  // A background refresh rebuilds results from the new access-filtered data.
  // Restore the same control or visible answer, never the old content or row index.
  preserveReadingPosition(){
    const host=libUI('library-workspace'),place=this.captureLocation();
    const active=host.contains(document.activeElement)?document.activeElement:null;
    const listTop=host.querySelector('.compass-map-list')?.scrollTop;
    const bounds=host.getBoundingClientRect();
    const visible=el=>{
      const rect=el.getBoundingClientRect();
      // Ignore subpixel overlap from scrolling to the next answer.
      return rect.bottom>=Math.max(0,bounds.top)+1&&rect.top<=Math.min(innerHeight,bounds.bottom)-1;
    };
    const anchor=active&&visible(active)?active:host.querySelector('.compass-answers[open]')&&
      [...host.querySelectorAll('.compass-answer')].find(visible);
    const top=anchor?.getBoundingClientRect().top;
    return ()=>{
      if(this.c.mode!=='library'||host.hidden)return;
      const list=host.querySelector('.compass-map-list');
      this.restoreCompassDetails(host,place);
      if(list&&listTop)list.scrollTop=listTop;
      host.scrollTop=place.offset;window.scrollTo(0,place.scroll);
      const target=host.contains(active)?active:libByKey(host,place.focus)||(place.elementId&&libUI(place.elementId));
      if(active&&document.activeElement!==target){
        const focus=target||host.querySelector('.compass-detail h3')||host.querySelector('.library-heading h1');
        if(!target)focus.tabIndex=-1;
        focus.focus({preventScroll:true});
        if(!target){focus.scrollIntoView({block:'nearest'});return;}
      }
      // Readers can scroll past the focused summary. Keep that answer in place
      // even if another participant lengthened a note higher up.
      const current=anchor===active?target:libByKey(host,anchor?.dataset.returnKey);
      if(current&&top!=null){
        const delta=current.getBoundingClientRect().top-top;
        if(list?.contains(current))list.scrollTop+=delta;
        else if(host.scrollHeight>host.clientHeight)host.scrollTop+=delta;
        else window.scrollBy(0,delta);
      }
    };
  }
  restoreCompassDetails(host,place){
    if(!place.selected||place.selected!==this.compassSelected)return;
    const answers=host.querySelector('.compass-answers'),calculation=host.querySelector('.compass-detail .compass-explanation');
    if(answers&&place.answers)answers.open=true;
    if(calculation&&place.calculation)calculation.open=true;
  }
  restorePosition(place,container){
    const host=libUI(container);
    this.restoreCompassDetails(host,place);
    const byKey=libByKey(host,place.focus);
    const target=byKey||(place.elementId&&libUI(place.elementId))||host.querySelector('input[type=search], button:not([hidden])');
    host.scrollTop=place.offset||0;window.scrollTo(0,place.scroll||0);
    target?.focus({preventScroll:true});
    if(target){
      const rect=target.getBoundingClientRect();
      if(rect.bottom<0||rect.top>=innerHeight)target.scrollIntoView({block:'nearest'});
    }
  }
  restoreLibrary(place){
    if(!place)return this.open('maps',{home:true});
    if(!this.c.showMode('library'))return false;
    this.section=place.section;this.home=place.home;this.browsing=place.browsing;
    this.discoveryView=place.view;this.listByOwner=!!place.listByOwner;this.compassPoint=place.point;this.compassSelected=place.selected;this.compassVersion=place.compassVersion;
    libUI('library-search').value=place.query;this.query=place.query.trim().toLowerCase();
    this.render();this.c.message();
    this.route({library:this.section,...(this.home?{home:'1'}:{}),...(this.browsing?{browse:this.discoveryView}:{})});
    this.restorePosition(place,'library-workspace');
    return true;
  }
  async returnFromSetup(){
    const place=this.setupOrigin,c=this.c;
    if(!place||c.startingComparison||this.returningSetup)return;
    // Consent may have changed since the chooser opened, even if the
    // participant never presses Create. Do not reopen a cached reader.
    if(c.account){
      this.returningSetup=place;this.context();
      let ok;
      try{ok=await c.account.refreshForNavigation();}
      finally{
        this.returningSetup=null;
        if(c.mode==='compare'&&!c.activeComparisonPair)this.context();
      }
      if(c.mode!=='compare'||this.setupOrigin!==place||c.activeComparisonPair)return;
      if(!ok){
        this.open('maps',{home:true});
        c.message('Could not confirm access to the shared map. Try Explore maps again when connected.');
        return;
      }
    }
    this.setupOrigin=this.fixedSourceId=null;
    if(place?.kind==='discover'){
      if(!this.c.workspace.maps.some(m=>m.id===place.id&&!m.unavailable&&!m.deletedAt)){
        this.restoreLibrary(place.from?.kind==='library'?place.from:null);
        this.c.message('This shared map is no longer available.');
        return;
      }
      if(!this.openSource(place.id,place.node,{from:place.from,citation:place.citation}))return;
      if(place.citation){
        const source=presentationRoute({source:place.id,node:place.node});
        history.replaceState({citation:place.citation},'','#'+source);
      }
      this.restorePosition(place,'discover-workspace');
    }else this.restoreLibrary(place);
  }
  sourceTab(){
    if(this.sourceOrigin?.kind==='pods')return 'pods';
    if(this.sourceOrigin?.kind==='individual')return 'individual';
    if(['compare','argument'].includes(this.sourceOrigin?.kind)||!this.backToConversation.hidden)return 'compare';
    return 'library';
  }
  updateSourceAction(){
    const map=this.c.participation.source();
    this.sourceAction.hidden=!map||this.c.participation.history||
      !!this.c.account?.community&&(!this.eligibleMap(map)||!this.backToConversation.hidden);
    this.sourceAction.textContent=map?.ownerId===(this.c.account?.actor?.id||this.c.participation.actorId)?'Compare this map':'Compare with my map';
  }
  sourceUnavailable(){
    const place=this.sourceOrigin;
    if(place?.kind==='library')this.restoreLibrary(place);
    else this.open('maps',{home:true});
    this.c.message('This source map is no longer available.');
  }
  async returnFromSource(){
    const c=this.c,place=this.sourceOrigin;
    if(!place)return this.open('maps',{home:true});
    if(place.kind==='library'){
      // A feed entry remembers only which of my maps I chose. Reopening
      // checks the current account projection before showing any cards.
      if(place.feedMap){
        if(this.restoreLibrary(place))c.questionnaire.feed?.open(place.feedMap);
        return;
      }
      const id=c.participation.mapId;
      const ok=!c.account||await c.account.refreshForNavigation();
      if(c.mode!=='discover'||place!==this.sourceOrigin||id!==c.participation.mapId)return;
      if(!ok){this.navigationError();return;}
      return this.restoreLibrary(place);
    }
    if(place.kind==='activity'){
      const activity=c.account?.activity;
      if(!activity)return;
      await activity.open();
      if(!activity.dialog.open)return;
      activity.dialog.scrollTop=place.scroll;
      const button=[...activity.dialog.querySelectorAll('[data-activity-control]')].find(el=>el.dataset.activityControl==='open-'+place.id);
      button?.focus({preventScroll:true});
      return;
    }
    if(place.kind==='pods'){
      if(!c.workspace.maps.some(m=>m.id===place.id&&!m.unavailable&&!m.deletedAt))return this.open('pods');
      c.participation.podMapId=place.id;c.participation.podNodeId=place.node;
      const visible=new Set(c.workspace.participants.map(p=>p.id));
      c.participation.peopleSelection=new Set(place.people.filter(id=>visible.has(id)));
      c.participation.requestedThreshold=place.threshold;
      if(c.showMode('pods')){this.route({pod:place.id});this.restorePosition(place,'pods-workspace');}
      return;
    }
    if(place.kind==='individual'&&c.activeMapId!==place.id)return this.open('maps');
    if(place.pair&&c.account?.community){
      const ok=await c.account.refreshForNavigation();
      if(c.mode!=='discover'||place!==this.sourceOrigin)return;
      if(!ok){this.navigationError();return;}
    }
    if(place.pair&&!c.workspace.comparisonThreads.some(t=>comparisonPairKey(t)===place.pair)){
      this.open('comparisons');c.message('This comparison is no longer available.');return;
    }
    const route=new URLSearchParams(place.route.slice(1));route.delete('layout');
    // Starting and then cancelling a different pair clears the active pair.
    // In that case restore the original proposal/entry through its own route.
    if(place.pair&&c.activeComparisonPair!==place.pair&&route.has('comparison')){
      this.route(Object.fromEntries(route));
      c.openComparisonRoute();
    }else{
      if(!c.showMode(place.kind))return;
      if(place.kind==='individual')libUI('map-select').value=place.id;
      this.route(Object.fromEntries(route));
    }
    this.restorePosition(place,place.kind==='individual'?'editor-main':place.kind==='argument'?'argument-workspace':'comparison-workspace');
  }
  navigationError(){
    if(libUI('workspace-message').hidden)this.c.message(accessCheckError);
  }
  async readSharedMap(id){
    const place=this.captureLocation(),url=location.href,c=this.c;
    const ok=!c.account||await c.account.refreshForNavigation();
    if(c.mode!=='library'||!this.browsing||location.href!==url||place.query!==libUI('library-search').value||
      place.selected!==this.compassSelected&&this.compassSelected)return;
    if(!ok){this.navigationError();return;}
    const map=c.workspace.maps.find(m=>m.id===id&&!m.unavailable&&!m.deletedAt&&m.visibility==='shared');
    if(!map){this.restoreLibrary(place);c.message('This shared map is no longer available.');return;}
    return this.openSource(id,null,{from:place});
  }
  showComparisons(){return this.open('comparisons',{check:!!this.c.account?.community});}
  open(section=this.section,{home=false,check=false}={}){
    if(this.c.account?.community&&!['definitions','comparisons'].includes(section))section='maps';
    if(!this.c.showMode('library'))return false;
    this.c.message();this.section=home?'maps':section;this.home=home;this.browsing=false;
    this.checkingShares=this.discoveryOrigin=this.sourceOrigin=this.setupOrigin=this.fixedSourceId=null;
    this.checkingPairs=null;
    this.compassPoint=this.compassSelected=null;
    this.query='';libUI('library-search').value='';
    this.route({library:this.section,...(home?{home:'1'}:{})});
    if(check)this.checkComparisons();else this.render();
    this.focusLibrary();
    return true;
  }
  focusLibrary(){
    libUI('library-workspace').scrollTop=0;
    window.scrollTo(0,0);
    const title=document.querySelector('.library-heading h1');
    title.tabIndex=-1;title.focus({preventScroll:true});
  }
  route(values){const hash=presentationRoute(values);history.replaceState(null,'',`${location.pathname}${location.search}#${hash}`);}
  eligibleMap(map){
    return !!map&&!map.unavailable&&!map.deletedAt&&(!this.c.account?.community||map.questionnaire?.status!=='draft');
  }
  ownedMaps(){return this.c.workspace.maps.filter(map=>!map.unavailable&&this.c.canEditMap(map));}
  name(map){return this.c.workspace.participants.find(p=>p.id===map.ownerId)?.name||map.person||'Participant';}
  matches(text){return !this.query||text.toLowerCase().includes(this.query);}
  card(title,description,action,label='Open',key=null,heading='h2'){
    const card=libEl('article','','library-card');card.append(libEl(heading,title),libEl('p',description),libButton(label,action,'',key));return card;
  }
  mapCard(map,{compact=false}={}){
    const c=this.c,draft=map.questionnaire?.status==='draft',resume=draft&&c.questionnaire?.editable(map);
    const form=findQuestionnaire(map.questionnaire?.version);
    const formName=form?.version===PILOT_VERSION?'U.S. questionnaire':form?questionnaireTitle(form):'Questionnaire';
    const kind=map.mapType==='reference'?'Reference map':draft?'Questionnaire draft · '+formName:
      map.questionnaire?formName:'Personal worldview';
    const updated=map.updatedAt?' · Updated '+new Date(map.updatedAt).toLocaleDateString():'';
    const community=c.account?.community,audience=c.account?.sharingSpace;
    const visibility=audience?(map.visibility==='shared'?'Shared with '+audience.name:'Only me'):
      map.visibility==='shared'?(c.fileMode?'Shared in this file':'Shared with beta participants'):'Private';
    const last=map.id===c.activeMapId?' · Last opened':'';
    const card=this.card(map.name,`${this.name(map)} · ${kind}${updated}${last}`,()=>this.openMap(map.id),'Open map','map:'+map.id);
    card.dataset.map=map.id;
    const actions=libEl('div','','library-actions'),badge=libEl('span',visibility,'library-visibility');
    badge.dataset.shared=String(map.visibility==='shared');
    actions.append(card.querySelector('button'));
    if(resume)actions.prepend(libButton('Resume questionnaire',()=>{if(this.openMap(map.id)!==false)c.questionnaire.open(map.id);},'','resume:'+map.id));
    if(!compact){
      if(!draft)actions.append(libButton('Copy map',()=>c.showMapDialog(false,{fromMapId:map.id}),'text-button','copy:'+map.id));
      if(community){
        if(!draft)actions.append(libButton('Compare',()=>this.compareWithMine(map.id),'text-button','compare:'+map.id));
        if(map.questionnaire?.status==='submitted')actions.append(libButton('Questionnaire results',()=>{
          if(this.openMap(map.id)!==false)c.questionnaire.open(map.id);
        },'text-button','results:'+map.id));
        if(map.visibility==='shared')card.append(libEl('p','Making this private ends access for members. They keep independent copies.','community-withdrawal'));
        if(!draft)actions.append(communityShareAction(c.account,map));
      }else if(c.account&&!c.account.facilitator?.context&&map.ownerId===c.account.actor?.id){
        if(map.mapType==='personal')actions.append(libButton('Export map file',()=>{
          const current=c.workspace.maps.find(m=>m.id===map.id);
          if(current&&!c.account.community&&!c.account.facilitator?.context)
            offerMapFile(current,c.account.actor?.id);
        },'text-button','export:'+map.id));
        actions.append(libButton('Delete map',()=>c.account.confirmMapDeletion(map.id),'text-button danger','delete:'+map.id));
      }
    }
    card.append(badge,actions);
    return card;
  }
  pairCard({thread,title,description}){
    const ws=this.c.workspace;
    const owners=[thread.aMapId,thread.bMapId].map(id=>{
      const map=ws.maps.find(m=>m.id===id&&!m.unavailable&&!m.deletedAt);
      return map?this.name(map):null;
    });
    const card=this.card(title,description,()=>this.c.discussion.openLibraryPair(thread.id),'Open comparison','comparison:'+thread.id);
    card.dataset.comparison=thread.id;
    const actions=libEl('div','','library-actions');
    if(owners.every(Boolean)){
      card.querySelector('h2').after(libEl('p',owners.join(' · '),'library-owners'));
      if(this.c.account?.community){
        const [a,b]=[thread.aMapId,thread.bMapId].map(id=>ws.maps.find(m=>m.id===id));
        const audience=libEl('span',this.comparisonAudience({a,b}),'library-visibility');
        audience.dataset.shared=String(a.visibility==='shared'&&b.visibility==='shared');
        card.append(audience);
      }
      actions.append(libButton('Conversations',()=>this.c.discussion.openLibraryPair(thread.id,{conversations:true}),'library-conversations','conversations:'+thread.id));
    }
    actions.append(card.querySelector('button'));card.append(actions);
    return card;
  }
  renderHome(host,maps,suggest){
    const summary=libEl('div','','library-home-summary');
    const mine=libEl('section','','library-recent-maps');
    const row=libEl('div','','library-row');
    row.append(libEl('h2','My maps'),libButton('View all maps →',()=>this.open('maps'),'library-section-maps text-button','all-maps'));
    mine.append(row);
    const recent=maps.slice(0,2);
    const last=maps.find(map=>map.id===this.c.activeMapId);
    if(last&&!recent.includes(last))recent[1]=last;
    for(const map of recent)mine.append(this.mapCard(map,{compact:true}));
    if(!recent.length)mine.append(libEl('p','Your first map starts private. You choose when to share it.','library-empty'));
    summary.append(mine);
    if(!suggest){
      const feature=libEl('section','','library-feature');
      feature.append(libEl('h2','Explore maps'),libEl('p','Find a shared worldview by name or see where maps meet on the compass.'),this.exploreButton);
      summary.append(feature);
    }
    host.append(summary);
    const pairs=libraryComparisonOrder(this.c.workspace);
    if(pairs.length){
      const heading=libEl('div','','library-row');
      heading.append(libEl('h2','Recent comparison'),libButton('View all comparisons →',()=>this.open('comparisons'),'text-button','all-comparisons'));
      host.append(heading,this.pairCard(pairs[0]));
    }
    const links=libEl('div','','library-actions library-home-links');
    links.append(libButton('Philosophy bank',()=>this.open('definitions'),'library-section-definitions text-button','philosophy'),this.createComparisonButton);
    host.append(links);
  }
  render(){
    this.renderContent();
    const host=libUI('library-results');
    if(!host||this.c.mode!=='library')return;
    // Give repeated controls their map, owner and audience as context. Use
    // local element IDs so arbitrary map names never become selectors.
    const cards=host.querySelectorAll('.library-card');
    cards.forEach((card,index)=>{
      const label=card.querySelector('h2,h3');
      if(!label)return;
      label.id='library-title-'+index;
      card.setAttribute('aria-labelledby',label.id);
      const ids=[label.id];
      const owner=card.querySelector('.library-owners')||card.querySelector('p');
      if(owner){owner.id='library-byline-'+index;ids.push(owner.id);}
      const badge=card.querySelector('.library-visibility');
      if(badge){badge.id='library-visibility-'+index;ids.push(badge.id);}
      for(const button of card.querySelectorAll('button'))button.setAttribute('aria-describedby',ids.join(' '));
    });
    let message='';
    if(this.communityPairs()&&this.checkingPairs)message=this.checkingPairs.message;
    else if(this.browsing&&this.checkingShares)message='Checking shared maps…';
    else if(this.query&&(!this.home||this.c.account?.community)){
      const count=this.browsing&&this.discoveryView==='compass'
        ?this.plottedCount
        :cards.length-Number(!this.browsing&&this.section==='definitions');
      message=count===0?'No matches':count===1?'1 match':count+' matches';
    }
    if(this.resultStatus.textContent!==message)this.resultStatus.textContent=message;
  }
  renderContent(){
    const host=libUI('library-results');
    if(!host)return;
    const ws=this.c.workspace,section=libUI('library-workspace'),actions=libUI('library-create');
    if(this.c.mode==='library')this.c.updateTopNavigation();
    section.classList.toggle('is-community',!!this.c.account?.community);
    this.createComparisonButton.classList.toggle('primary',!!this.c.account?.community);
    if(this.c.account?.community)return this.renderCommunity(section,host,actions);
    this.communityNav?.remove();this.communityPilot?.remove();
    const headings={maps:'My maps',comparisons:'Comparisons',pods:'Pods',definitions:'Philosophy bank'};
    const title=this.home?'Map Library':this.browsing?'Explore maps':headings[this.section];
    const heading=section.querySelector('h1');
    if(heading.textContent!==title)heading.textContent=title;
    const search=libUI('library-search'),nav=this.sections;
    section.classList.toggle('is-home',this.home);
    section.classList.toggle('is-exploring',this.browsing);
    if(this.home||this.browsing)nav.remove();
    else{
      if(!nav.isConnected)section.querySelector('label[for="library-search"]').before(nav);
      for(const button of nav.children)button.setAttribute('aria-current',String(button.className==='library-section-'+this.section));
    }
    const label=section.querySelector('label[for="library-search"]');
    search.hidden=label.hidden=this.home;
    label.textContent=this.browsing?'Search shared maps':'Find in this section';
    search.placeholder=this.browsing?'Search by map or owner name':this.section==='maps'?'Search my maps':'Search by name';
    host.replaceChildren();
    const owned=this.section==='maps'?libraryMapOrder(this.ownedMaps()):null;
    const suggest=owned&&this.c.account?.actor&&!this.c.account.facilitator?.context&&offeredQuestionnaires().length>0&&
      (owned.length===0||owned.length===1&&canStartQuestionnaire(owned[0]));
    const intro=section.querySelector('.library-heading p');
    intro.hidden=!suggest;
    intro.textContent=suggest&&this.c.account?.practice?'Create a practice map in '+this.c.account.practice.name+'. Changes last until you reload.':suggest?'Choose a questionnaire to turn your answers into an editable map. You can save a private draft and come back later. If you share your map, everyone in the beta can read its nodes, including ones you add in replies. Conversations stay between map owners.':'';
    this.createMapButton.classList.toggle('primary',!suggest);
    // The signed-out homepage has no Explore control. Keep navigation and
    // these entry points independent from questionnaire eligibility.
    actions.replaceChildren();this.exploreButton.className='';
    section.classList.toggle('is-chooser',!!owned&&!this.home);
    if(!this.browsing){
      if(suggest)actions.append(this.questionnaireButton,this.blankButton);
      if(!suggest||!this.home)actions.append(this.createMapButton);
      if(owned&&!this.home&&this.c.account?.actor&&!this.c.account.facilitator?.context&&!this.c.account.community)
        actions.append(libButton('Import map file',()=>openMapImport(this.c.account),'','import-map'));
      if(!this.home&&!owned)actions.append(this.createComparisonButton);
      if(owned&&(!this.home||suggest))actions.append(this.exploreButton);
      const feed=this.c.questionnaire?.feed;
      if(owned&&feed?.actor()&&owned.some(map=>feed.usable(map)))actions.append(feed.trigger);
    }
    if(this.home){this.renderHome(host,owned,suggest);return;}
    if(this.browsing){this.renderDiscovery(host);return;}
    if(this.section==='definitions')this.definitions.render(host,this.query);
    if(owned)for(const map of owned){
      if(this.matches(`${map.name} ${this.name(map)}`))host.append(this.mapCard(map));
    }
    if(this.section==='comparisons'){
      if(!this.query)host.append(this.card('Start a comparison','Choose two maps or find a shared map to compare with yours.',()=>this.createComparison(),'Choose maps','choose-maps'));
      this.exploreButton.className='library-browse';host.append(this.exploreButton);
      for(const summary of libraryComparisonOrder(ws)){
        const {thread,title}=summary;
        const maps=ws.maps.filter(m=>[thread.aMapId,thread.bMapId].includes(m.id)&&!m.unavailable&&!m.deletedAt);
        if(this.matches(title+' '+maps.map(m=>this.name(m)).join(' ')))host.append(this.pairCard(summary));
      }
    }
    if(this.section==='pods'&&!this.c.account?.facilitator?.context){
      const groups=libButton('Find groups',()=>this.c.consensus.open('pods'),'library-browse');
      groups.id='pod-groups';host.append(groups);
    }
    if(this.section==='pods')for(const map of ws.maps.filter(m=>!m.unavailable)){
      if(!this.matches(map.name+' '+this.name(map)))continue;
      host.append(this.card(`Shared nodes in ${map.name}`,`Derived from co-signs on ${this.name(map)}’s map. Choose people and a threshold to inspect their shared wording.`,()=>{this.c.participation.podMapId=map.id;this.c.participation.peopleSelection=null;if(this.c.showMode('pods'))this.route({pod:map.id});},'Inspect derived pod','pod:'+map.id));
    }
    if(!host.children.length||[...host.children].every(child=>child.classList.contains('library-browse'))){const empty=libEl('div','','library-empty');empty.append(libEl('h2',this.query?'No matching work':'Choose your starting point'),libEl('p',this.query?'Try another name or clear the search.':'Create your first map. It starts private; you can share it when ready.'));if(!this.query)empty.append(libButton('Create your first map',()=>this.c.showMapDialog(),'','create-first'));host.append(empty);}
  }
  communityQuestionnaireSettings(){
    const account=this.c.account,space=account.community;
    if(account.spaces?.testSpaces||!['owner','facilitator'].includes(space?.role)||!space.questionnaireSetting)return;
    const {enabled,revision,version}=space.questionnaireSetting;
    const current=findQuestionnaire(version),available=offeredQuestionnaires();
    if(!current||!available.length)return;
    const dialog=libEl('dialog','','community-panel-dialog'),header=libEl('header'),body=libEl('div','','sharing-body');
    const title=libEl('h2','Questionnaire settings'),close=libButton('Close',()=>dialog.close());
    dialog.id='community-questionnaire-dialog';title.id=dialog.id+'-title';title.tabIndex=-1;title.autofocus=true;
    dialog.setAttribute('aria-labelledby',title.id);
    const audience=libEl('section','','community-audience'),status=libEl('p');
    audience.append(libEl('h3',space.name),libEl('p',questionnaireTitle(current)+' · '+(communityQuestionnaireOffered(space)?'On':'Off')));
    const label=libEl('label','Questionnaire for new maps'),choice=libEl('select'),summary=libEl('p');
    choice.id=label.htmlFor='community-questionnaire-version';
    for(const definition of available)choice.append(new Option(questionnaireTitle(definition),definition.version));
    if(questionnaireOffered(version))choice.value=version;
    summary.id='community-questionnaire-summary';summary.setAttribute('aria-live','polite');
    choice.setAttribute('aria-describedby',summary.id);
    status.setAttribute('role','status');status.tabIndex=-1;
    const confirm=libButton('',async()=>{
      const selected=choice.value,turnOn=!enabled||version!==selected;
      if(account.community!==space||!questionnaireOffered(selected))return dialog.close();
      confirm.disabled=close.disabled=choice.disabled=true;
      dialog.setAttribute('aria-busy','true');status.textContent='Saving…';
      try{
        await account.spaces.setQuestionnaire(turnOn,revision,selected);
        if(!dialog.isConnected||account.community!==space)return;
        dialog.close();this.render();
        libUI('community-questionnaire-settings')?.focus({preventScroll:true});
        this.c.message((turnOn?questionnaireTitle(findQuestionnaire(selected))+' enabled for ':'New questionnaire starts are off for ')+space.name+'.');
      }catch(error){
        if(!dialog.isConnected)return;
        status.textContent=error.message||'Could not confirm this change. Check your connection and try again.';
        status.focus();
      }finally{
        confirm.disabled=close.disabled=choice.disabled=false;dialog.removeAttribute('aria-busy');
      }
    },'primary');
    confirm.id='community-questionnaire-confirm';
    const update=()=>{
      const definition=findQuestionnaire(choice.value);
      summary.textContent=definition.description+' '+communityQuestionnaireSummary(definition);
      confirm.textContent=!enabled?'Enable questionnaire':version===choice.value?'Disable new starts':'Switch questionnaire';
    };
    choice.onchange=update;update();
    header.append(title,close);
    body.append(audience,label,choice,summary,
      libEl('p','Members can choose this questionnaire or start a blank map. Only the author can see a private draft or result.'),
      libEl('p','Switching or pausing keeps existing drafts, answers and sharing choices. Members can still finish their maps.'),status,confirm);
    dialog.append(header,body);
    dialog.oncancel=event=>{if(close.disabled)event.preventDefault();};
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);dialog.showModal();
  }
  communityPairs(){
    return !!this.c.account?.community&&this.section==='comparisons'&&!this.browsing;
  }
  // While a membership and both source maps are being checked, let a
  // reader continue to type. Filter the fresh projection by the latest text.
  async checkComparisons(){
    if(!this.communityPairs()||this.c.mode!=='library')return false;
    if(this.checkingPairs?.pending)return this.checkingPairs.pending;
    const check=this.checkingPairs={message:'Checking comparisons…'};
    this.render();
    check.pending=this.c.account.refreshForNavigation().then(ok=>{
      if(this.checkingPairs!==check||this.c.mode!=='library'||!this.communityPairs())return false;
      this.checkingPairs=ok?null:{message:accessCheckError};
      this.render();
      return ok;
    });
    return check.pending;
  }
  renderCommunityComparisons(host){
    if(this.checkingPairs){
      const notice=libEl('div','','library-empty');
      notice.append(libEl('p',this.checkingPairs.message));
      if(this.checkingPairs.message===accessCheckError)notice.append(libButton('Check again',()=>this.checkComparisons()));
      host.append(notice);
      return;
    }
    const ws=this.c.workspace;
    for(const summary of libraryComparisonOrder(ws)){
      const {thread,title}=summary;
      const maps=[thread.aMapId,thread.bMapId].map(id=>ws.maps.find(m=>m.id===id));
      if(maps.every(m=>this.eligibleMap(m))&&this.matches(title+' '+maps.map(m=>this.name(m)).join(' ')))
        host.append(this.pairCard(summary));
    }
    if(!host.childElementCount){
      const empty=libEl('div','','library-empty');
      empty.append(libEl('h2',this.query?'No matching comparisons':'Compare two maps'),
        libEl('p',this.query?'Try a map or owner name.':'Choose a shared map and one of your own. Select a node to ask about it. Only the two map owners can read the conversation.'));
      host.append(empty);
    }
  }
  renderCommunityPilot(){
    const space=this.c.account.community,{questionnaireSetting:setting,role}=space;
    const definition=findQuestionnaire(setting?.version),available=communityQuestionnaireOffered(space);
    const manager=!this.c.account.spaces?.testSpaces&&(role==='owner'||role==='facilitator');
    if(this.browsing||this.section!=='maps'||!definition||(!available&&(!manager||!offeredQuestionnaires().length))){
      this.communityPilot?.remove();return;
    }
    const pilot=this.communityPilot??=libEl('section','','community-pilot');
    pilot.setAttribute('aria-label','Community questionnaire');
    const intro=libEl('div'),actions=libEl('div','','library-actions');
    intro.append(libEl('h2',questionnaireTitle(definition)),libEl('p',available?
      communityQuestionnaireSummary(definition)+' Your map starts private. You choose whether to share it.':
      'New starts are off. Members can still finish existing drafts.'));
    if(available){
      const start=libButton('Start questionnaire',()=>this.c.showMapDialog(false,{questionnaire:true}),'primary');
      start.id='library-questionnaire';start.setAttribute('aria-haspopup','dialog');
      actions.append(start);
    }
    if(manager){
      const settings=libButton('Questionnaire settings',()=>this.communityQuestionnaireSettings(),'text-button');
      settings.id='community-questionnaire-settings';settings.setAttribute('aria-haspopup','dialog');
      actions.append(settings);
    }
    pilot.classList.toggle('available',available);
    pilot.replaceChildren(intro,actions);
    if(!pilot.isConnected)this.communityNav.before(pilot);
  }
  renderCommunity(section,host,actions){
    const account=this.c.account,philosophy=this.section==='definitions'&&!this.browsing;
    const comparisons=this.communityPairs();
    const label=section.querySelector('label[for="library-search"]'),search=libUI('library-search');
    // Only use suggestions from the current membership, even if a refresh
    // restores the original Library home route.
    section.classList.remove('is-home','is-chooser','is-exploring');
    this.sections.remove();
    const pilot=account.spaces?.testSpaces;
    section.querySelector('.library-heading h1').textContent=comparisons?'Comparisons':
      pilot&&philosophy?'Philosophy':pilot&&!this.home&&!this.browsing?'My maps':'Map Library';
    const intro=section.querySelector('.library-heading p');
    const owned=this.section==='maps'&&!this.browsing?this.ownedMaps():null;
    const first=pilot===true&&owned?.length===0&&!this.query;
    intro.hidden=!first;intro.textContent='';
    if(first){
      const count=this.c.workspace.maps.filter(m=>m.visibility==='shared'&&this.eligibleMap(m)).length;
      intro.textContent='Take the questionnaire to compare your answers, or choose Explore maps to browse '+
        (count===1?'one fictional map':count+' fictional maps')+' in '+account.community.name+'.';
    }
    if(!this.communityNav){
      this.communityNav=libEl('nav','','library-sections');
      this.communityNav.setAttribute('aria-label','Community library');
      this.communityNav.append(libButton('My maps',()=>this.open('maps'),'library-section-maps'),
        libButton('Explore maps',()=>this.exploreSharedMaps(),'library-section-browse'),
        libButton('My comparisons',()=>this.showComparisons(),'library-section-comparisons'),
        libButton('Philosophy',()=>this.open('definitions'),'library-section-definitions'));
      this.reviewCommunity=libButton('Review sharing',()=>communitySharingReview(this.c.account));
      this.reviewCommunity.id='community-review-sharing';this.reviewCommunity.setAttribute('aria-haspopup','dialog');
    }
    if(!this.communityNav.isConnected)label.before(this.communityNav);
    this.renderCommunityPilot();
    const current=this.browsing?'browse':this.section;
    for(const button of this.communityNav.children)button.setAttribute('aria-current',String(button.className==='library-section-'+current));
    this.createMapButton.classList.toggle('primary',!first);
    actions.replaceChildren();
    if(!first)actions.append(comparisons?this.createComparisonButton:this.createMapButton,this.reviewCommunity);
    const feed=this.c.questionnaire?.feed;
    if(owned&&feed?.actor()&&owned.some(map=>feed.usable(map)))actions.append(feed.trigger);
    label.hidden=search.hidden=first;
    label.textContent=philosophy?'Find an idea':comparisons?'Search comparisons':this.browsing?'Search shared maps':'Search my maps';
    search.placeholder=philosophy?'Search by title or wording':this.browsing||comparisons?'Search by map or owner name':'Search by map name';
    host.replaceChildren();
    if(philosophy)return this.definitions.render(host,this.query);
    if(comparisons)return this.renderCommunityComparisons(host);
    if(this.checkingShares&&this.browsing){
      host.append(libEl('p','Checking shared maps…','library-empty'));
      return;
    }
    const maps=this.browsing?this.c.workspace.maps.filter(map=>map.visibility==='shared'&&!map.unavailable&&!map.deletedAt&&
      map.questionnaire?.status!=='draft').sort((a,b)=>a.name.localeCompare(b.name)||this.name(a).localeCompare(this.name(b))||a.id.localeCompare(b.id)):
      libraryMapOrder(owned);
    if(this.browsing){
      const {questionnaireSetting:setting,name}=account.community;
      // Disabling new starts preserves any maps that are still shared. The
      // Compass must never depend on private answers, even the reader's own.
      const available=communityQuestionnaireOffered(account.community)&&findQuestionnaire(setting.version)?.scoring||
        maps.some(map=>map.questionnaire?.status==='submitted'&&findQuestionnaire(map.questionnaire.version)?.scoring);
      if(!available){
        this.discoveryView='list';this.compassSelected=this.compassPoint=null;
      }
      const heading=libEl('div','','library-discovery-heading');
      heading.append(libEl('h2',name),this.discoveryControls(!!available));
      host.append(heading);
      const matching=maps.filter(map=>this.matches(map.name+' '+this.name(map)));
      if(this.discoveryView==='compass'){
        heading.append(libEl('p','Choose a point to see shared answers. Maps without scores on both axes are in List.'));
        this.plottedCount=renderCompassDiscovery(host,this,matching);
        return;
      }
      if(this.renderSharedList(host,heading,matching))return;
    }else{
      for(const map of maps)if(this.matches(map.name))host.append(this.mapCard(map));
      if(host.childElementCount)return;
    }
    const empty=libEl('div','','library-empty');
    if(first){
      empty.append(libEl('h2','Prefer a blank map?'),
        libEl('p','You can add your own ideas from scratch. Only questionnaire answers place you on the Compass.'),
        this.createMapButton);
      host.append(empty);
      return;
    }
    const heading=this.query?'No matching maps':this.browsing?'No shared maps yet':'Your first map here';
    const note=this.query?'Try another name or clear the search.':this.browsing?
      'Maps shared with this community will appear here.':'Create a map with three empty frames, or explore what others have shared. Your map starts private.';
    empty.append(libEl('h2',heading),libEl('p',note));host.append(empty);
  }
  async exploreSharedMaps(){
    if(!this.c.account)return this.openDiscovery();
    // The other member may have shared or withdrawn a map since our last
    // read. Let people type immediately, but wait for current permissions
    // before showing results. Opening a saved route already has fresh data.
    const from=this.captureLocation();
    this.checkingShares=from;
    if(!this.openDiscovery('list',{from})){this.checkingShares=null;return;}
    if(libUI('workspace-message').textContent===accessCheckError)this.c.message();
    const ok=await this.c.account.refreshForNavigation();
    if(this.checkingShares!==from)return;
    this.checkingShares=null;
    if(this.c.mode!=='library'||!this.browsing||this.discoveryOrigin!==from)return;
    if(!ok){this.restoreLibrary(from);this.navigationError();return;}
    this.render();
  }
  openDiscovery(view='list',{from=this.captureLocation()}={}){
    if(!this.c.showMode('library'))return false;
    this.discoveryOrigin=from?.kind==='library'&&!from.browsing?from:null;
    if(this.checkingShares!==this.discoveryOrigin)this.checkingShares=null;
    this.section='comparisons';this.home=false;this.browsing=true;this.discoveryView=view;this.listByOwner=false;
    this.compassPoint=this.compassSelected=null;this.query='';
    libUI('library-search').value='';this.render();this.route({library:'comparisons',browse:view});
    this.focusLibrary();libUI('library-search').focus({preventScroll:true});return true;
  }
  discoveryControls(compass=true){
    const controls=libEl('div','','compass-view-switch');controls.setAttribute('role','group');controls.setAttribute('aria-label','Browse shared maps');
    if(compass)for(const [view,label] of [['list','List'],['compass','Compass']]){
      const toggle=libButton(label,async()=>{
        if(this.c.account?.community&&!await this.checkCommunityDiscovery())return;
        this.discoveryView=view;this.compassPoint=this.compassSelected=null;this.render();this.route({library:'comparisons',browse:view});
        (libUI('discovery-'+view)||libUI('library-search')).focus();
      });
      toggle.id='discovery-'+view;toggle.setAttribute('aria-pressed',String(this.discoveryView===view));controls.append(toggle);
    }
    if(!this.c.account?.facilitator?.context){
      const groups=libButton('Find groups',()=>this.c.consensus.open('discovery'));
      groups.id='discovery-groups';controls.append(groups);
    }
    return controls;
  }
  async checkCommunityDiscovery(){
    const c=this.c,url=location.href,query=this.query;
    const ok=await c.account.refreshForNavigation();
    if(!c.ready||c.mode!=='library'||!this.browsing||location.href!==url||this.query!==query)return false;
    if(!ok)this.navigationError();
    return ok;
  }
  async openCommunityPoint({id=null,key=null}){
    // Never reuse names, counts or answers from the clicked chart. Resolve
    // the map ID or exact coordinates against the newly authorized maps.
    if(!await this.checkCommunityDiscovery())return;
    if(this.discoveryView==='compass'){
      this.compassSelected=id;this.compassPoint=key;this.render();
    }
    const target=libUI('library-results').querySelector('.compass-detail h3')||libUI('library-search');
    target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
    if(id&&this.compassSelected!==id)this.c.message('This map is no longer on the Compass.');
    else if(key&&this.compassPoint!==key)this.c.message('No shared maps remain at this point.');
    else this.c.message();
  }
  renderDiscovery(host){
    const origin=this.discoveryOrigin;
    const back=origin?.home||!origin?'Map Library':origin.section==='maps'?'My maps':'Comparisons';
    const heading=libEl('div','','library-discovery-heading');
    heading.append(libButton('← '+back,()=>this.restoreLibrary(origin),'','discovery-back'));
    if(this.checkingShares){
      host.append(heading,libEl('p','Checking shared maps…','library-empty'));
      return;
    }
    heading.append(this.discoveryControls());
    heading.append(libEl('p',this.discoveryView==='compass'?'Select a point to explore a map and its shared answers.':'Choose a shared map to read it or compare it with one of your own.'));
    host.append(heading);
    const actor=this.c.account?.actor?.id||this.c.participation.actorId;
    const maps=this.c.workspace.maps.filter(m=>!m.unavailable&&!m.deletedAt&&m.visibility==='shared'&&m.questionnaire?.status!=='draft'&&(m.ownerId!==actor||m.questionnaire?.status==='submitted')&&this.matches(`${m.name} ${this.name(m)}`)).sort((a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base',numeric:true})||this.name(a).localeCompare(this.name(b),'en')||a.id.localeCompare(b.id));
    if(this.discoveryView==='compass'){this.plottedCount=renderCompassDiscovery(host,this,maps);return;}
    if(!this.renderSharedList(host,heading,maps))host.append(libEl('p',this.query?'No shared maps match. Try another map name or person.':'No other shared maps are available yet.','library-empty'));
  }
  sharedMapCard(map){
    const account=this.c.account,actor=account?.actor?.id||this.c.participation.actorId;
    const form=findQuestionnaire(map.questionnaire?.version);
    const description='By '+this.name(map)+(form?' · '+questionnaireTitle(form):'');
    const card=this.card(map.name,description,()=>this.readSharedMap(map.id),'View map','view:'+map.id,this.listByOwner?'h3':'h2');
    card.dataset.map=map.id;
    let row=card;
    if(account?.community){
      row=libEl('div','','library-actions');
      row.append(card.querySelector('button'),libButton('Copy map',()=>this.c.showMapDialog(false,{fromMapId:map.id}),'text-button','copy:'+map.id));
      const badge=libEl('span','Shared with '+account.community.name,'library-visibility');badge.dataset.shared='true';
      card.append(badge,row);
    }
    if(map.ownerId!==actor)row.append(libButton('Compare with my map',()=>this.compareWithMine(map.id),'','compare:'+map.id));
    return card;
  }
  renderSharedList(host,heading,maps){
    const label=libEl('label','List by','profile-order'),select=libEl('select');
    select.id='library-list-order';select.setAttribute('aria-controls',host.id);
    select.append(new Option('Map title','title'),new Option('Map owner','owner'));
    select.value=this.listByOwner?'owner':'title';
    let checking=false;
    select.onchange=async()=>{
      // Honor the latest keyboard selection and focus even if a person
      // tabs to a map while a slow access check is still in progress.
      if(checking)return;
      checking=true;
      const ok=!this.c.account||await this.checkCommunityDiscovery();
      checking=false;
      if(!ok||this.discoveryView!=='list'){
        select.value=this.listByOwner?'owner':'title';return;
      }
      const resume=this.preserveReadingPosition();
      this.listByOwner=select.value==='owner';this.render();resume();
    };
    label.append(select);heading.append(label);
    if(!this.listByOwner){
      for(const map of maps)host.append(this.sharedMapCard(map));
      return maps.length;
    }
    // Build an author view only from current, already filtered results.
    // Shared display names never combine distinct membership identities.
    const owners=new Map();
    for(const map of maps){
      if(!owners.has(map.ownerId))owners.set(map.ownerId,{name:this.name(map),maps:[]});
      owners.get(map.ownerId).maps.push(map);
    }
    const groups=[...owners.values()].sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true,sensitivity:'base'}));
    for(const [index,group] of groups.entries()){
      const section=libEl('section','','profile-map-group'),header=libEl('header'),name=libEl('h2',group.name);
      name.id='profile-name-'+index;
      section.setAttribute('aria-labelledby',name.id);
      const count=group.maps.length;
      header.append(name,libEl('span',count+(this.query?' matching':' shared')+(count===1?' map':' maps')));
      section.append(header);
      for(const map of group.maps)section.append(this.sharedMapCard(map));
      host.append(section);
    }
    return maps.length;
  }
  openMap(id,nodeId=null,{edit=true}={}){
    const map=this.c.workspace.maps.find(m=>m.id===id&&!m.unavailable);if(!map){this.open('maps');this.c.message('This map is unavailable.');return false;}
    if(!this.c.canEditMap(map))return this.openSource(id,nodeId);
    if(!this.c.editor.beforeLeave()||!this.c.showMode('individual'))return false;
    this.c.captureActive();this.c.loadMap(id);this.c.showMode('individual');this.c.populateMaps();this.c.updateNavigation();
    if(nodeId&&map.nodes.some(n=>n.id===nodeId)){
      if(edit)this.c.editor.focusNode(nodeId);else this.c.editor.outlineAction(nodeId,'select');
    }else if(document.activeElement!==libUI('map-select'))libUI('map-heading').focus();
    this.route({map:id,...(nodeId?{node:nodeId}:{})});return true;
  }
  openSource(id,nodeId=null,{citation=null,origin=null,from=this.captureLocation()}={}){
    if(!this.c.workspace.maps.some(m=>m.id===id&&!m.unavailable&&!m.deletedAt)){
      this.c.message('This source map is unavailable.');return false;
    }
    const p=this.c.participation,previous=p.mapId;
    p.mapId=id;
    if(!this.c.showMode('discover')){p.mapId=previous;return false;}
    this.sourceOrigin=citation?null:from?.kind==='discover'?from.from:from;
    const label={library:'Explore maps',individual:'my map',compare:'comparison',argument:'Argument',pods:'pod',activity:'Activity'};
    this.backSource.textContent='← Back to '+(this.sourceOrigin?.feedMap?'People to think with':label[this.sourceOrigin?.kind]||'Map Library');
    this.backSource.hidden=!!citation;
    this.citationAlert.hidden=true;
    this.backToConversation.hidden=!citation;
    this.c.updateTopNavigation();
    this.c.message();
    this.c.participation.openMap(id,nodeId);
    const source={source:id,...(nodeId?{node:nodeId}:{})};
    if(!citation){
      this.route(source);
      libUI('discover-workspace').scrollTop=0;
      window.scrollTo(0,0);
      this.backSource.focus({preventScroll:true});
      return true;
    }
    // Keep the comparison and entry IDs out of a shared source link. The
    // browser's Back action and the visible button reach the same entry.
    if(origin){
      citation.origin=origin.toString();
      history.replaceState({citation},'','#'+origin);
      history.pushState({citation},'','#'+presentationRoute(source));
    }
    requestAnimationFrame(()=>{
      if(this.c.mode!=='discover'||this.backToConversation.hidden)return;
      this.c.presentation?.refresh();
      this.backToConversation.focus({preventScroll:true});
      this.backToConversation.scrollIntoView({block:'start'});
    });
    return true;
  }
  citationAvailable({actor,comparison,entry,source,node}){
    const ws=this.c.workspace,r=ws.discussions.find(r=>r.id===entry&&r.comparisonId===comparison);
    const target=r?.interaction?.reference?.target;
    return this.c.discussion.actor()===actor&&target?.mapId===source&&target.nodeId===node
      &&interactionReferenceChoices(ws,comparison).some(choice=>choice.mapId===source&&choice.target.nodeId===node);
  }
  citationUnavailable(){
    if(this.open('comparisons'))this.c.message('This conversation or its referenced node is unavailable.');
  }
  citationError(){
    const message='Could not check access. Check your connection, finish any pending edits and try again.';
    if(this.c.mode==='discover'&&!this.backToConversation.hidden){
      this.citationAlert.hidden=false;this.citationAlert.textContent=message;
    }else if(this.c.mode==='compare'&&!this.c.discussion.host.hidden)this.c.discussion.interactions.error(this.c.discussion.host,message);
    else this.c.message(message);
  }
  async followCitation(record){
    const c=this.c,d=c.discussion,{mapId,nodeId}=record.interaction.reference.target;
    const citation={actor:d.actor(),comparison:record.comparisonId,entry:record.id,source:mapId,node:nodeId};
    const origin=presentationRoute({comparison:record.comparisonId,view:record.interaction.mode,entry:record.id});
    if(d.dialogue.active){
      origin.set('view','dialogue');origin.set('map',d.dialogue.target.mapId);origin.set('node',d.dialogue.target.nodeId);
    }
    const url=location.href;
    if(c.account&&!await c.account.refresh()){if(location.href===url)this.citationError();return;}
    if(c.mode!=='compare'||d.dirty||d.saving||d.actor()!==citation.actor)return;
    // Losing access also closes the old panel and clears its entry URL.
    if(!this.citationAvailable(citation)){
      if(location.href===url||d.host.hidden&&d.thread()?.id===citation.comparison)this.citationUnavailable();
      return;
    }
    if(location.href!==url||d.host.hidden)return;
    this.openSource(mapId,nodeId,{citation,origin});
  }
  async compareWithMine(id,request=null){
    const c=this.c,origin=this.captureLocation(),url=location.href;
    const ok=!c.account||await c.account.refreshForNavigation();
    if(c.mode!==origin.kind||location.href!==url)return;
    if(origin.kind==='library'&&(origin.browsing!==this.browsing||origin.query!==libUI('library-search').value||
      origin.selected!==this.compassSelected&&this.compassSelected))return;
    if(origin.kind==='discover'&&(c.participation.mapId!==id||origin.node!==c.participation.nodeId))return;
    if(!ok){this.navigationError();return;}
    const map=c.workspace.maps.find(m=>m.id===id&&this.eligibleMap(m));
    if(request){
      if(origin.id!==request.mapId||origin.node!==request.nodeId||!c.discussion.interactions.requestAvailable(request)){
        c.message('This view changed or is no longer shared. Review it before starting a question.');return;
      }
      origin.request=request;
    }
    if(map&&map.ownerId===this.comparisonActor())return this.createComparison(id,null,null,c.account?.community?origin:null);
    if(!map||map.visibility!=='shared'){
      if(origin.kind==='library')this.restoreLibrary(origin);
      else this.sourceUnavailable();
      c.message('This shared map is no longer available.');return false;
    }
    return this.createComparison(null,null,id,origin);
  }
  comparisonActor(){return this.c.account?.actor?.id||this.c.participation.actorId;}
  createComparison(mapId=null,nodeId=null,otherMapId=null,origin=null){
    if(this.c.discussion?.dialogue?.active&&!this.c.discussion.dialogue.close())return;
    if(!this.c.showMode('compare')||!this.c.canLeaveComparison()||!this.c.argument.canLeave())return;
    this.c.argument.reset();this.c.clearComparison();this.c.activeComparisonPair=null;
    this.setupOrigin=origin;this.fixedSourceId=origin?otherMapId:null;this.mapFilter.value='';
    this.c.sides={a:{mapId,nodeId},b:{mapId:otherMapId,nodeId:null}};this.c.populateMaps();this.c.renderComparison(true);this.c.setComparisonRoute();
    this.c.message();
    const first=libUI('compare-map-a');
    if(!first.disabled)first.focus();
    else if(!this.startMyMap.hidden)this.startMyMap.focus();
    else (this.cancelSetup.hidden?libUI('comparison-library'):this.cancelSetup).focus();
    return true;
  }
  async changeComparisonMaps(){
    // Saved pairs have a stable order. The community chooser always
    // lists the current member's maps first, regardless of who started it.
    if(this.c.account?.community&&!await this.c.discussion.checkCommunityPair())return;
    const {a,b}=this.c.sides;
    if(this.c.account?.community&&this.c.workspace.maps.some(m=>m.id===b.mapId&&m.ownerId===this.comparisonActor()))
      return this.createComparison(b.mapId,b.nodeId,a.mapId);
    this.createComparison(a.mapId,a.nodeId,b.mapId);
  }
  comparisonAudience({a,b}){
    if(this.c.fileMode)return 'Workspace file';
    if(!this.c.accountMode)return 'Workspace conversation';
    if([a,b].some(m=>!m||m.unavailable||m.deletedAt))return 'Source unavailable';
    if(a.ownerId===b.ownerId||a.visibility!=='shared'||b.visibility!=='shared')
      return this.c.account?.facilitator?.context?'Private comparison':'Only you';
    return 'Both map owners only';
  }
  context(){
    const c=this.c,proposal=c.mode==='argument'?c.argument.proposal():c.workspace.comparisons.find(p=>p.id===c.editingRecord),version=proposal&&comparisonProposalVersions(proposal).find(v=>v.revision===(c.mode==='argument'?c.argument.revision:comparisonProposalVersions(proposal).at(-1).revision));
    const maps=Object.fromEntries(['a','b'].map(side=>[side,c.workspace.maps.find(m=>m.id===(proposal?.[`${side}MapId`]||c.sides[side].mapId))]));
    const ordered=[...new Set(['a','b'].map(side=>maps[side]?.id).filter(Boolean))].sort();
    for(const side of ['a','b']){
      const map=maps[side],identity=libUI(`comparison-identity-${side}`),owner=map?this.name(map):side==='a'?'First source':'Second source';
      identity.querySelector('strong').textContent=map?.name||'Choose a map';identity.querySelector('small').textContent=owner;
      identity.dataset.identity=ordered.indexOf(map?.id)===1?'two':'one';identity.title=map?`${map.name} by ${owner}`:'Choose a source map';
      for(const letter of document.querySelectorAll(`#comparison-workspace .map-letter[for$="-${side}"],#comparison-workspace .source-picker[aria-label$="map ${side.toUpperCase()}"] .map-letter`)){letter.dataset.identity=identity.dataset.identity;letter.title=identity.title;}
    }
    const choosing=c.mode==='compare'&&!c.activeComparisonPair;
    libUI('comparison-map-setup').hidden=!choosing;libUI('comparison-context').classList.toggle('choosing-maps',choosing);
    if(libUI('change-comparison-maps'))libUI('change-comparison-maps').hidden=choosing;
    // A preview cannot bypass the explicit comparison choice by posting a
    // reply or creating a thread from a node while the picker is still open.
    libUI('comparison-workspace').inert=choosing;
    c.discussion.conversationsButton.disabled=c.discussion.search.button.disabled=c.discussion.recordsToggle.disabled=choosing;
    if(choosing)this.setupContext(maps);
    libUI('comparison-context-question').textContent=version?`Proposal ${version.revision} · ${version.question}`:choosing?'Choose both source maps below.':'Select nodes or connections to relate, inquire, or argue.';
    const status=proposal?comparisonConsensus(c.workspace,proposal):null,badge=libUI('comparison-context-state');
    badge.textContent=status?.label||(choosing?'Choose source maps':this.comparisonAudience(maps));
    badge.dataset.state=status?.state||'pending';
    badge.classList.toggle('conversation-visibility',!choosing&&!status&&c.accountMode);
    for(const [id,mode]of [['compare-view-mode','compare'],['argument-mode','argument']])libUI(id).setAttribute('aria-pressed',String(c.mode===mode));
  }
  setupContext(maps){
    const c=this.c,fixed=!!this.fixedSourceId,busy=!!(c.startingComparison||this.returningSetup);
    const available=c.workspace.maps.filter(m=>this.eligibleMap(m));
    const missingOwn=(fixed||c.accountMode)&&!available.some(m=>m.ownerId===this.comparisonActor());
    const missingOther=c.account?.community&&!available.some(m=>m.ownerId!==this.comparisonActor()&&m.visibility==='shared');
    this.startMyMap.textContent=c.account?.community?'Create my map':'Create my first map';
    this.mapFilter.hidden=!fixed||missingOwn;this.mapFilter.disabled=busy;
    this.cancelSetup.hidden=!this.setupOrigin;this.cancelSetup.disabled=busy;
    this.startMyMap.hidden=!missingOwn||!!c.account?.facilitator?.context;this.startMyMap.disabled=busy;
    for(const side of ['a','b']){
      const select=libUI('compare-map-'+side),map=maps[side];
      const title=fixed||c.account?.community?(side==='a'?'Your map':'Shared map'):(side==='a'?'First source map':'Second source map');
      select.labels[0].textContent=title;select.setAttribute('aria-label',title);
      select.disabled=busy||select.options.length<2||(fixed&&side==='b');
      const details=libUI('comparison-map-details-'+side);
      details.textContent=map&&!map.unavailable&&!map.deletedAt?`${this.name(map)} · ${map.visibility==='shared'?'Shared':'Private'}`:'';
    }
    const error=c.comparisonSelectionError(),saved=!error&&c.selectedComparison(),start=libUI('start-comparison');
    start.disabled=!!error||busy;start.hidden=!this.startMyMap.hidden;
    start.textContent=busy?'Checking maps…':saved?'Open comparison':'Create comparison';
    libUI('comparison-map-help').textContent=missingOwn&&c.account?.community?'Create a map or finish your questionnaire before comparing with another member.':
      missingOwn?(fixed?'Start a map of your own to compare, or cancel to continue browsing.':'Start a map of your own before comparing with a shared map.'):
      missingOther?'You can start a comparison when another member shares a map in this community.':
      !fixed&&available.length<2?'A comparison needs two different maps. Return to the Library to create another map or explore shared maps.':
      fixed&&this.mapFilter.value&&libUI('compare-map-a').options.length===1?'No maps match your search. Try a different name.':
      error||(saved?'This comparison is already saved. Open it to continue.':'Creating this comparison keeps each map’s current visibility.');
    if(!error&&c.accountMode){
      const owners=maps.a.ownerId===maps.b.ownerId;
      const privateMap=maps.a.visibility!=='shared'||maps.b.visibility!=='shared';
      libUI('comparison-map-help').textContent+=owners?' Both maps are yours. Only you can read this comparison.':
        privateMap?' Only you can read this comparison now. Sharing your map later may let the other owner read earlier messages.':
        ' Only the two map owners can read this conversation.';
    }
    if(this.setupOrigin?.request){
      const prompt=this.setupOrigin.request.kind==='source'?'Request a source':'Ask about two views';
      const help=libUI('comparison-map-help');
      const guidance=maps.a?.visibility==='private'?' You can save a question for yourself. To send one, choose a shared map or review sharing in Map settings.':'';
      help.textContent=prompt+' · '+help.textContent+guidance+' Opening or creating a comparison sends no question.';
    }
  }
  openRoute(){
    const route=new URLSearchParams(location.hash.slice(1));
    const citation=history.state?.citation;
    if(citation){
      if(!this.citationAvailable(citation)){this.citationUnavailable();return true;}
      if(route.get('source')===citation.source&&route.get('node')===citation.node){
        this.openSource(citation.source,citation.node,{citation});return true;
      }
    }
    if(route.has('comparison'))return false;
    // A saved selection restores reading; explicit editing commands still open the form.
    if(route.has('map'))this.openMap(route.get('map'),route.get('node'),{edit:false});
    else if(route.has('source')){
      const id=route.get('source');
      // A cancelled leave prompt must keep the editor and its draft intact.
      if(this.c.workspace.maps.some(m=>m.id===id&&!m.unavailable&&!m.deletedAt))this.openSource(id,route.get('node'),{from:null});
      else if(this.open('comparisons'))this.c.message('This source map is unavailable.');
    }
    else if(route.has('pod')){const id=route.get('pod');if(!this.c.account?.community&&this.c.workspace.maps.some(m=>m.id===id&&!m.unavailable)){this.c.participation.podMapId=id;this.c.showMode('pods');}else this.open('pods');}
    else if(route.get('library')==='comparisons'&&['list','compass'].includes(route.get('browse')))this.openDiscovery(route.get('browse'),{from:null});
    else this.open(['maps','comparisons','pods','definitions'].includes(route.get('library'))?route.get('library'):'maps',{home:!route.has('library')||route.get('home')==='1'});
    return true;
  }
}
