import {accountKey} from './account-model.mjs';
import {betaSignupNotice} from './home-ui.mjs';
import {libraryMapOrder} from './library-summary.mjs';
import {questionnaireAnswers,scoreQuestionnaire} from './questionnaire-model.mjs';
import {communitySharingReview} from './community-sharing-ui.mjs';

// Show the saved audience, independent of the current editor or Library search.
// A review reads the account but never flushes a draft or grants new access.
export function installSharingReview(account,menu){
  const c=account.controller;
  const element=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const button=(label,action)=>{
    const b=element('button',label);b.type='button';b.onclick=action;return b;
  };
  const trigger=button('Review sharing',open);
  trigger.id='review-sharing';trigger.setAttribute('aria-haspopup','dialog');menu.prepend(trigger);

  function open(){
    if(!account.actor||!c.ready||account.facilitator?.context)return;
    if(account.community)return communitySharingReview(account);
    const actorId=account.actor.id,epoch=account.facilitator?.epoch;
    const dialog=element('dialog');dialog.id='sharing-review';
    dialog.setAttribute('aria-labelledby','sharing-title');
    dialog.innerHTML=`<header role="presentation"><h2 id="sharing-title" tabindex="-1" autofocus>Review sharing</h2></header>
      <div class="sharing-body" role="region" aria-labelledby="sharing-title" tabindex="0">
        <p role="status" tabindex="-1"></p>
        <div class="sharing-content"></div>
      </div>`;
    const status=dialog.querySelector('[role=status]'),content=dialog.querySelector('.sharing-content');
    let busy=false;
    const close=button('Close',()=>dialog.close());dialog.querySelector('header').append(close);
    dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);dialog.showModal();
    const current=()=>dialog.open&&c.ready&&account.actor?.id===actorId&&!account.facilitator?.context&&account.facilitator?.epoch===epoch;
    const clean=()=>!account.saving&&!account.loading&&!account.blocked&&!c.workspaceDirty&&!c.editor.hasDraft()&&!c.comparisonDirty&&!c.discussion?.dirty&&!c.argument?.dirty;
    const focusStart=el=>{el.focus({preventScroll:true});el.scrollIntoView({block:'start'});};
    const notify=text=>{status.textContent=text;focusStart(status);};
    const count=(n,word)=>n+' '+word+(n===1?'':'s');

    async function read(){
      status.textContent='Checking your saved maps…';content.replaceChildren();
      const previous=clean()?account.revisions:null;
      try{
        const data=await account.request('/api/workspace');
        if(!current()||data.actor.id!==actorId)throw Error();
        // Reconcile lost acknowledgements with the editor, without applying
        // an older response over a draft or another in-flight save.
        if(previous===account.revisions&&clean())account.accept(data);
        show(data.workspace.maps,data.revisions);
        status.textContent='';
        if(!dialog.contains(document.activeElement))focusStart(dialog.querySelector('h2'));
      }catch{
        if(!dialog.open)return;
        notify('Couldn’t check this account. Confirm you’re signed in and try again.');
        content.append(button('Check again',read));
      }
    }
    function show(maps,revisions){
      const own=maps.filter(m=>m.ownerId===actorId&&!m.deletedAt&&!m.unavailable);
      const shared=libraryMapOrder(own.filter(m=>m.visibility==='shared'));
      const total=element('h3',shared.length?count(shared.length,'shared map'):'No shared maps');
      const audience=element('p',account.practice?
        'Everyone in '+account.practice.name+' can read and copy shared nodes. Practice changes stay in this tab. You can switch members to see another person’s view.':
        [betaSignupNotice(account.signup),'Everyone in the beta, including people who join later, can read and copy shared nodes. Your conversations stay between the map owners.'].filter(Boolean).join(' '));
      content.replaceChildren(total,audience);
      const list=element('ul');list.setAttribute('role','list');
      for(const map of shared){
        const row=element('li'),info=element('div'),actions=element('div');row.dataset.map=map.id;
        const details=[map.mapType==='reference'?'Reference map':'Worldview'];
        if(map.questionnaire?.status==='submitted'){
          const answers=questionnaireAnswers(map);
          details.push(count(Object.keys(answers).length,'answer'),count(Object.values(answers).filter(a=>a.note?.trim()).length,'note'));
          if(scoreQuestionnaire(answers,map.questionnaire.version)?.plottable)details.push('On the Compass');
        }else details.push(count(map.nodes.filter(n=>n.parent!==null).length,'node'));
        const description=element('p',details.join(' · '));description.id='sharing-map-'+list.childElementCount;
        info.append(element('h4',map.name),description);
        const revision=revisions[accountKey('map',map.id)];
        const view=button('Open map',()=>{
          if(!current()||!clean())return notify('Finish your current edit or save before opening another map.');
          if(revision!==account.revisions[accountKey('map',map.id)])return notify('This map has changed. Close this window and choose Refresh maps first.');
          dialog.close();c.library.openMap(map.id);
        });
        const change=button('Make private…',()=>confirmChange(map,revision,change,description.textContent));
        for(const b of [view,change]){
          b.setAttribute('aria-label',b.textContent+' — '+map.name);
          b.setAttribute('aria-describedby',description.id);
        }
        actions.append(view,change);row.append(info,actions);list.append(row);
      }
      if(shared.length)content.append(list);
      const privateNote=own.length>shared.length?(shared.length?'Your other maps are private. ':'Your maps are private. '):'';
      content.append(element('p',privateNote+'Members can see your display name and your co-signs on shared maps. People can keep copies they’ve made.'));
    }
    function confirmChange(map,revision,opener,description){
      status.textContent='';
      const panel=element('section');content.hidden=true;content.after(panel);
      const heading=element('h3','Make “'+map.name+'” private?');heading.tabIndex=-1;heading.id='sharing-question';
      const selected=element('p',description);selected.id='sharing-selection';
      const answers=map.questionnaire?' This also hides your answers, notes and any Compass point.':'';
      const effect=element('p','Other members will lose access to this map and its conversations.'+answers+' They may keep earlier records and copies, including copied notes and ratings.');
      const back=()=>{panel.remove();content.hidden=false;};
      const cancel=button('Cancel',()=>{back();opener.focus();});
      const confirm=button('Make private',async()=>{
        if(busy||!current())return;
        if(!clean())return notify('Finish your current edit or save before changing sharing.');
        busy=close.disabled=cancel.disabled=confirm.disabled=true;
        notify('Checking and saving…');
        try{
          await account.commitCandidate(workspace=>{
            const key=accountKey('map',map.id);
            const latest=workspace.maps.find(m=>m.id===map.id&&m.ownerId===actorId&&!m.deletedAt&&!m.unavailable);
            if(!current()||!latest)throw Error();
            if(latest.visibility==='private')return {changes:[]};
            if(account.revisions[key]!==revision)throw Error();
            const value={...latest,visibility:'private',revision:latest.revision+1,updatedAt:new Date().toISOString()};
            return {changes:[{kind:'map',id:map.id,expectedRevision:revision,value}]};
          });
          back();show(c.workspace.maps,account.revisions);notify('“'+map.name+'” is private.');
        }catch{
          back();content.replaceChildren(button('Check again',read));
          notify('Couldn’t confirm this change. Check the latest sharing settings before trying again.');
        }finally{busy=close.disabled=cancel.disabled=confirm.disabled=false;}
      });
      confirm.className='primary';effect.id='sharing-effect';
      confirm.setAttribute('aria-describedby',[heading.id,selected.id,effect.id].join(' '));
      panel.append(heading,selected,effect,cancel,confirm);focusStart(heading);
    }
    read();
  }
}
