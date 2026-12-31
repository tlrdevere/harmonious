// Each space opens in a fresh document. Editors, autosave closures, history
// callbacks and account snapshots can never be retargeted to another space.
export class WorkspaceSpaces{
  constructor(account){
    this.a=account;
    this.c=account.controller;
    this.prefix='harmonious-space:';
    this.rechecking=false;
    this.leaving=false;
    this.groups=[];
    this.focus=()=>{if(!document.hidden)this.check();};
  }
  get id(){return this.a.community?.id||'';}
  get personalName(){return this.testSpaces?'Harmonious':'Harmonious beta';}
  get scope(){
    const {membershipId,permissionRevision}=this.a.community;
    return {membershipId,permissionRevision};
  }
  get endpoint(){return '/api/communities/'+this.id;}
  async start(session){
    const hash=new URLSearchParams(location.hash.slice(1));
    const target=hash.get('space');
    this.testSpaces=session.communities===true&&session.testSpaces===true&&!session.testAccount;
    if(!session.communities){
      if(hash.has('space'))return this.unavailable();
      return true;
    }
    this.operator=session.actor.id;
    let list;
    try{list=await this.a.request('/api/communities');}
    catch(error){
      if(target||this.id)throw error;
      // A disabled or unavailable community service must not lock an
      // existing beta account out of its personal maps.
      if(this.testSpaces){
        if(!this.select)this.mount();
        this.select.replaceChildren(new Option(this.personalName,''));
        this.select.disabled=true;
        this.notice.textContent='Couldn’t load your test spaces.';
        this.retry.hidden=false;
      }
      return true;
    }
    if(list.actorId!==this.operator)return this.unavailable();
    const group=list.communities.find(item=>item.id===target);
    if(hash.has('space')&&(!group||hash.getAll('space').length!==1))return this.unavailable();
    if(this.id&&group?.membershipId!==this.a.community.membershipId)return this.unavailable();
    this.a.community=group?{...group}:null;
    if(group){
      document.body.dataset.community=group.id;
      this.a.facilitator.menu.hidden=true;
      this.a.testAccounts.manage.hidden=true;
      this.a.communities.session({});
      // These fictional members have no personal accounts to block.
      if(this.testSpaces)this.a.safety.session({});
      for(const id of ['open-workspace','download-workspace','workspace-file','reload-workspace']){
        const field=document.getElementById(id);field.hidden=true;field.disabled=true;
      }
      if(!document.getElementById('workspace-label')){
        const label=document.createElement('span');label.id='workspace-label';
        document.getElementById('map-heading').before(label);
      }
      if(hash.has('pod')){
        history.replaceState(null,'','#space='+group.id+'&library=maps');
      }
    }
    if(!this.select)this.mount();
    this.update(list);
    this.restore();
    return true;
  }
  mount(){
    const bar=document.createElement('div');
    bar.id='workspace-spaces';
    const label=document.createElement('label');
    label.textContent='Space';label.htmlFor='workspace-space';
    this.select=document.createElement('select');
    this.select.id=label.htmlFor;
    this.select.onchange=()=>{
      const next=this.select.value;
      this.select.value=this.id;
      this.switchTo(next);
    };
    this.notice=document.createElement('span');this.notice.setAttribute('role','status');
    this.retry=document.createElement('button');this.retry.type='button';
    this.retry.textContent='Retry';this.retry.hidden=true;
    this.retry.onclick=()=>this.check();
    bar.append(label,this.select);
    if(this.testSpaces){
      this.help=document.createElement('span');
      this.help.id='space-help';
      this.select.setAttribute('aria-describedby',this.help.id);
      bar.append(this.help);
    }
    bar.append(this.notice,this.retry);
    // The account menu is closed during editing and phone layouts hide
    // the top bar status. Keep failed autosaves actionable in every view.
    if(this.id){
      this.saveRetry=document.createElement('button');
      this.saveRetry.id='community-retry-save';this.saveRetry.type='button';
      this.saveRetry.textContent='Community busy · Retry save';
      this.saveRetry.hidden=true;
      this.saveRetry.onclick=()=>this.a.save();
      bar.append(this.saveRetry);
    }
    document.getElementById('workspace-message').before(bar);
    document.addEventListener('visibilitychange',this.focus);
    window.addEventListener('focus',this.focus);
    window.addEventListener('pageshow',e=>{if(e.persisted)this.focus();});
    if(this.id)this.poll=setInterval(this.focus,30000);
  }
  update({communities,actorId}){
    if(!this.select||this.leaving||actorId!==this.operator)return;
    const current=communities.find(g=>g.id===this.id);
    if(this.id&&(current?.membershipId!==this.a.community.membershipId||
      current.permissionRevision!==this.a.community.permissionRevision))return this.unavailable(!!current);
    // Use the same short reference as the membership list when two
    // audiences would otherwise have the same name, including in dialogs.
    const seen=new Set([this.personalName]),duplicates=new Set();
    for(const {name} of communities){
      if(seen.has(name))duplicates.add(name);
      seen.add(name);
    }
    const groups=communities.map(g=>duplicates.has(g.name)?{...g,name:g.name+' #'+g.id.slice(0,8).toUpperCase()}:g);
    // Leave native keyboard selection undisturbed on an unchanged poll.
    if(this.select.options.length&&(!this.help||this.help.textContent)&&JSON.stringify(groups)===JSON.stringify(this.groups))return;
    this.groups=groups;
    if(this.id){
      this.a.community.name=this.groups.find(g=>g.id===this.id).name;
      document.getElementById('workspace-label').textContent=this.a.community.name;
    }
    const option=(value,label)=>{
      const item=document.createElement('option');
      item.value=value;item.textContent=label;
      return item;
    };
    this.select.replaceChildren(option('',this.personalName),...this.groups.map(({id,name})=>option(id,name)));
    this.select.value=this.id;
    this.select.disabled=!communities.length;
    if(this.help)this.help.textContent=this.id?'Work saves to your account. Fictional members can’t reply.':
      communities.length?'Switch spaces to explore fictional maps.':'No test spaces available.';
    this.clearPositions(new Set(['beta',...communities.map(g=>g.membershipId)].map(id=>this.prefix+actorId+':'+id)));
  }
  forgetGroups(){
    // The existing beta owns its own draft recovery on account changes.
    // No previous account's community inspection may survive an identity
    // change, even if both browser windows remained visible.
    if(this.id||!this.select)return;
    document.querySelector('#member-safety-dialog[data-community-review]')?.close();
    this.groups=[];
    this.help?.remove();
    this.select.removeAttribute('aria-describedby');
    this.select.replaceChildren(new Option('Harmonious beta',''));
    this.select.disabled=true;
    this.clearPositions();
  }
  offline(){
    this.c.consensus?.close?.(false);
    this.notice.textContent='Access check failed. Reconnect to save.';
    this.retry.hidden=false;
  }
  async check(){
    if(!this.select||this.leaving||this.rechecking||this.a.facilitator?.context)return;
    this.rechecking=true;
    try{
      const list=await this.a.request('/api/communities');
      if(this.leaving)return;
      if(list.actorId!==this.operator)return this.id?this.unavailable():this.forgetGroups();
      this.update(list);
      if(this.leaving)return;
      this.notice.textContent='';this.retry.hidden=true;
      if(this.id&&this.c.ready&&!this.a.loading&&!this.a.saving)await this.a.refresh({checkPair:true});
    }catch(error){
      if(this.leaving)return;
      if([401,403,404].includes(error.status))return this.id?this.unavailable():this.forgetGroups();
      if(this.id)this.offline();
      else if(this.testSpaces){
        this.notice.textContent='Couldn’t load your test spaces.';
        this.retry.hidden=false;
      }
    }finally{this.rechecking=false;}
  }
  // Store navigation only in this tab. Never store a workspace or form
  // content. Forget positions on logout, membership loss and account change.
  key(member){return this.prefix+this.operator+':'+(member?.membershipId||'beta');}
  clearPositions(keep=new Set()){
    try{
      for(const key of Object.keys(sessionStorage))
        if(key.startsWith(this.prefix)&&!keep.has(key))sessionStorage.removeItem(key);
    }catch{}
  }
  remember(){
    const place=this.c.library.captureLocation();
    if(!['library','individual','discover','compare','argument'].includes(place.kind))return;
    const route=new URLSearchParams(location.hash.slice(1));
    route.delete('space');
    const target={route:route.toString(),offset:place.offset||0,scroll:place.scroll,query:place.section==='comparisons'&&!place.browsing?'':place.query||''};
    try{sessionStorage.setItem(this.key(this.a.community),JSON.stringify(target));}catch{}
  }
  restore(){
    if(!history.state?.restoreSpace)return;
    history.replaceState(null,'',location.href);
    let pos;
    try{pos=JSON.parse(sessionStorage.getItem(this.key(this.a.community)));}catch{}
    if(!pos||typeof pos.route!=='string')return;
    const route=new URLSearchParams(pos.route);
    route.delete('space');
    if(this.id)route.set('space',this.id);
    history.replaceState(null,'','#'+route);
    this.position=pos;
  }
  afterLoad(){
    const pos=this.position;
    this.position=null;
    if(!pos||!this.c.ready)return;
    if(this.c.mode==='library'&&pos.query){
      const input=document.getElementById('library-search');
      input.value=pos.query;input.dispatchEvent(new Event('input'));
    }
    // Let Outline mount its cards and select the routed node first. The
    // initial document is too short to restore a saved reading position.
    const destination=location.href;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(this.leaving||!this.c.ready||location.href!==destination)return;
      const host=document.querySelector('#library-workspace:not([hidden]),#discover-workspace:not([hidden])');
      if(host)host.scrollTop=pos.offset;
      window.scrollTo(0,pos.scroll);
    }));
  }
  pending(){
    const c=this.c;
    return c.workspaceDirty||c.comparisonDirty||c.discussion?.dirty||c.argument?.dirty||
      c.library.definitions?.dirty||c.questionnaire?.session?.dirty||c.editor.hasDraft();
  }
  navigate(id,route){
    this.remember();
    const dest=route||new URLSearchParams({library:'maps'});
    if(!route&&id&&this.testSpaces)dest.set('home','1');
    if(id)dest.set('space',id);else dest.delete('space');
    this.leaving=true;
    clearTimeout(this.a.timer);clearTimeout(this.a.draftTimer);
    this.c.ready=false;
    history.replaceState({restoreSpace:!route},'','#'+dest);
    location.reload();
  }
  async switchTo(id,route=null){
    const a=this.a,c=this.c;
    if(this.leaving||!c.ready||a.facilitator?.context||id===this.id)return;
    if(a.saveRequest)try{await a.saveRequest;}catch{}
    if(a.loading||a.saving){c.message('Please wait for saving to finish before switching spaces.');return;}
    const group=this.groups.find(g=>g.id===id);
    if(id&&!group){c.message('This community is unavailable.');return;}
    if(!this.pending()&&!route)return this.navigate(id);
    if(document.querySelector('#workspace-switch-dialog'))return;
    const dialog=document.createElement('dialog');
    dialog.id='workspace-switch-dialog';dialog.className='account-settings-dialog';
    dialog.setAttribute('aria-labelledby','workspace-switch-title');
    const title=document.createElement('h2');
    title.id='workspace-switch-title';title.textContent='Switch to '+(group?.name||this.personalName)+'?';
    const info=document.createElement('p');info.setAttribute('role','status');
    info.textContent=this.pending()?'These changes belong to '+(a.community?.name||this.personalName)+'. You can finish editing here before switching.':'Open this link in the selected space?';
    const actions=document.createElement('div');actions.className='community-actions';
    const choice=(name,click,style='')=>{
      const button=document.createElement('button');
      button.type='button';button.className=style;button.textContent=name;button.onclick=click;
      actions.append(button);
    };
    clearTimeout(a.draftTimer);clearTimeout(a.timer);
    dialog.onclose=()=>{dialog.remove();if(!this.leaving&&c.workspaceDirty)a.schedule();};
    choice(this.pending()?'Keep editing':'Cancel',()=>dialog.close());
    if(this.pending()){
      choice('Discard changes',()=>this.navigate(id,route),'danger');
      if(!c.editor.hasChildDraft?.()&&!c.comparisonDirty&&!c.discussion?.dirty&&!c.argument?.dirty&&
        !c.library.definitions?.dirty&&!c.questionnaire?.session?.dirty){
        choice('Save and switch',async()=>{
          actions.inert=true;
          try{
            await a.save();
            if(!this.pending()&&!a.blocked&&!a.saving)return this.navigate(id,route);
            info.textContent='Changes still need attention. Finish saving in this space first.';
          }finally{actions.inert=false;}
        },'primary');
      }
    }else choice('Switch space',()=>this.navigate(id,route),'primary');
    dialog.append(title,info,actions);document.body.append(dialog);dialog.showModal();
  }
  async changeRoute(event){
    const next=new URLSearchParams(location.hash.slice(1)),id=next.get('space')||'';
    if(id!==this.id){
      history.replaceState(null,'',event.oldURL);
      await this.switchTo(id,next);
      return true;
    }
    if(this.id){
      const url=location.href;
      const restoring=this.c.restoringComparisonRoute;
      this.c.restoringComparisonRoute=true;
      let current;
      try{current=await this.a.refreshForNavigation();}
      finally{this.c.restoringComparisonRoute=restoring;}
      if(!current){
        if(!this.leaving&&location.href===url){
          history.replaceState(null,'',event.oldURL);
          this.c.message('Finish your edit or reconnect before opening this link.');
        }
        return true;
      }
      if(this.leaving||location.href!==url||!this.retry.hidden)return true;
    }
    return false;
  }
  audiences(){
    const {workspace}=this.c,actor=this.a.actor.id;
    const mine=new Map(workspace.maps.filter(m=>m.ownerId===actor).map(m=>[m.id,m]));
    const result=new Map();
    for(const t of workspace.comparisonThreads){
      const map=mine.get(t.aMapId)||mine.get(t.bMapId);
      if(map)result.set(t.id,{visibility:map.visibility,revision:this.a.revisions[JSON.stringify(['map',map.id])]});
    }
    return result;
  }
  bindAudience(body,reviewed){
    const ids=new Set(body.changes.filter(c=>c.kind==='discussion'&&c.value.comparisonId).map(c=>c.value.comparisonId));
    if(!ids.size)return;
    body.discussionAudience=Object.fromEntries([...ids].map(id=>{
      if(!reviewed.has(id))throw Error('Reopen this conversation to check who can read it.');
      return [id,reviewed.get(id)];
    }));
  }
  async request(path,body,method){
    if(this.leaving)throw Error('The workspace is closing.');
    const [route,query]=path.split('?'),workspace=route==='/api/workspace';
    if(!workspace&&!['/api/comparisons','/api/activity','/api/activity/open','/api/activity/read','/api/activity/mute'].includes(route))
      throw Error('Return to Harmonious beta for this action.');
    if(body!==undefined&&!this.retry.hidden)throw Error('Reconnect and check access before saving.');
    const scope=this.scope;
    const params=new URLSearchParams(query);
    for(const [name,value] of Object.entries(scope))params.set(name,value);
    if(body?.changes&&!body.discussionAudience)this.bindAudience(body,this.audiences());
    try{
      const questionnaire=body?.changes?.some(change=>change.kind==='map'&&change.value.questionnaire);
      if(questionnaire)body={...body,questionnaireRevision:this.a.community.questionnaireSetting?.revision};
      const result=await this.a.request(this.endpoint+route.slice(4)+(body===undefined?'?'+params:''),
        body===undefined?undefined:{...body,...scope},method);
      if(this.leaving)throw Error('The workspace is closing.');
      if(workspace&&body===undefined){
        if(result.actor?.id!==scope.membershipId)return this.unavailable();
        // A retry inside a modal rechecks the same membership and permission
        // revision before writing. The outside Retry control is inert there.
        this.notice.textContent='';this.retry.hidden=true;
      }
      return result;
    }catch(error){
      if(error.status===401||workspace&&(error.status===404||body===undefined&&error.status===403))this.unavailable();
      else if(!workspace&&[403,404].includes(error.status))await this.check();
      else if(!this.leaving&&workspace&&(!error.status||error.status>=500))this.offline();
      throw error;
    }
  }
  async setQuestionnaire(enabled,expectedRevision,version){
    const a=this.a,space=a.community;
    if(!space||this.leaving||!this.retry.hidden)throw Error('Check community access first.');
    if(a.saveRequest)await a.saveRequest;
    if(a.saving||a.loading||a.blocked||this.pending())throw Error('Finish saving before changing questionnaire settings.');
    a.saving=true;
    try{
      const {questionnaireSetting}=await a.request(this.endpoint+'/questionnaire',{
        ...this.scope,enabled,version,expectedRevision
      });
      if(!this.leaving&&a.community===space)space.questionnaireSetting=questionnaireSetting;
    }catch(error){
      if(error.status===401)this.unavailable();
      else if([403,404].includes(error.status))await this.check();
      else if(error.status===409){
        // Read the current choice so the next dialog reflects a concurrent
        // organizer's decision. Never resubmit a stale choice automatically.
        const latest=await a.request('/api/workspace');
        if(!this.leaving&&a.community===space)a.accept(latest);
        throw Error('Questionnaire settings changed. Close this window and review the current setting.');
      }else if(!this.leaving&&(!error.status||error.status>=500))this.offline();
      throw error;
    }finally{a.saving=false;a.status();}
  }
  async share(mapId,visibility,expectedRevision){
    const a=this.a;
    if(!this.id||this.leaving||!this.retry.hidden)throw Error('Check community access first.');
    if(a.saveRequest)await a.saveRequest;
    if(a.saving||a.loading||a.blocked||this.pending())throw Error('Finish saving changes before reviewing sharing.');
    a.saving=true;
    try{
      await a.request(this.endpoint+'/sharing',{...this.scope,mapId,visibility,expectedRevision});
      const data=await a.request('/api/workspace');
      if(!this.leaving)a.accept(data);
    }catch(error){
      if(error.status===401)this.unavailable();
      else if([403,404].includes(error.status))await this.check();
      else if(!this.leaving&&(!error.status||error.status>=500))this.offline();
      throw error;
    }finally{a.saving=false;a.status();}
  }
  unavailable(canReload=false){
    if(this.leaving)return false;
    const a=this.a,c=this.c,dirty=this.pending();
    this.c.consensus?.close?.(false);
    this.leaving=true;this.clearPositions();
    clearInterval(this.poll);clearInterval(a.poll);
    clearTimeout(a.draftTimer);clearTimeout(a.timer);
    c.ready=false;
    document.body.inert=false;
    document.body.className='';
    const main=document.createElement('main');
    main.id='workspace-unavailable';
    const title=document.createElement('h1');
    title.textContent=canReload?'Your community permissions changed':'This workspace is unavailable';
    const info=document.createElement('p');
    info.textContent=dirty?'Your unsaved changes could not be kept. Nothing was moved to another space.':'Check your membership or return to your personal maps.';
    if(!canReload&&this.operator&&!this.testSpaces)info.textContent+=' If your membership ended, check Communities → Past work in your personal workspace.';
    const back=document.createElement('button');
    back.textContent='Return to '+this.personalName;
    back.onclick=()=>{history.replaceState(null,'','#library=maps');location.reload();};
    main.append(title,info,back);
    if(canReload){
      const reload=document.createElement('button');
      reload.textContent='Reopen community';reload.onclick=()=>location.reload();main.append(reload);
    }
    document.body.replaceChildren(main);
    back.focus();return false;
  }
}
