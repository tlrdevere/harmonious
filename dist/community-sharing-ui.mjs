import {accountClone,accountKey,mapFingerprint,stableJSON} from './account-model.mjs';
import {createOwnedMap} from './adoption.mjs';
import {libraryMapOrder} from './library-summary.mjs';
import {questionnaireOffered,questionnaireDefinition,questionnaireTitle} from './questionnaire-catalog.mjs';
import {canStartQuestionnaire,startQuestionnaire} from './questionnaire-model.mjs';

const communityEl=(tag,text='',cls='')=>{
  const el=document.createElement(tag);el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
const communityButton=(label,action,cls='')=>{
  const button=communityEl('button',label,cls);button.type='button';button.onclick=action;
  return button;
};
const communityMapRevision=(account,id)=>account.revisions[accountKey('map',id)];
const communityCurrent=(account,space)=>!!space&&account.controller.ready&&!account.facilitator?.context&&
  account.community?.id===space.id&&account.community?.membershipId===space.membershipId&&
  account.community?.permissionRevision===space.permissionRevision&&account.actor?.id===space.membershipId;
const communityNotice='Current and future members can read, copy and co-sign your nodes. They can see attached Philosophy entries and later edits. A site administrator may inspect shared content for safety, even across a block.';
const communityWithdrawal='Making a map private ends other members’ access. People keep independent copies. Changing its audience never makes past conversations public.';
const testSpaceNotice='Shared maps appear in Explore maps only in this test space. Its other members are fictional.';
const testSpaceWithdrawal='Make a map private to remove it from Explore maps and the Compass. Your conversations stay in this space.';
function sharingNotice(account,map){
  if(account.spaces?.testSpaces)return testSpaceNotice+(map.questionnaire?
    ' This includes your questionnaire answers, notes and any Compass point.':'');
  return communityNotice+(map.questionnaire?' '+communityAnswerNotice(map):'');
}
function communityAnswerNotice(map){
  const scored=questionnaireDefinition(map.questionnaire.version).scoring;
  const content=scored?'answers, notes and any point on this community’s Compass':'answers and notes';
  return 'Members can see your questionnaire '+content+'. Changes you save will be visible to them.';
}

export function communityQuestionnaireSummary(definition){
  const total=definition.items.length,core=definition.items.filter(item=>item.core).length;
  const counts=core&&core<total?`${core} core statements and ${total-core} optional ones.`:
    total===1?'1 statement.':total+' statements.';
  return counts+(definition.scoring?' Enough ratings give you a Compass estimate.':' You get a map without a score.');
}

export function communityQuestionnaireOffered(space){
  const setting=space?.questionnaireSetting;
  return setting?.enabled===true&&questionnaireOffered(setting.version);
}

export function communityMapAudience(space,map){
  return map?.visibility==='shared'?'Shared with '+space.name:'Only me · '+space.name;
}

// A modal belongs to the exact membership under which it opened. Late replies
// must not navigate the next workspace or apply to a different membership.
function communityPanel(account,id,title){
  const space=account.community,dialog=communityEl('dialog','','community-panel-dialog');
  dialog.id=id;
  const heading=communityEl('h2',title),header=communityEl('header');
  heading.id=id+'-title';heading.tabIndex=-1;heading.autofocus=true;
  dialog.setAttribute('aria-labelledby',heading.id);
  const close=communityButton('Close',()=>dialog.close()),body=communityEl('div','','sharing-body');
  const status=communityEl('p');status.tabIndex=-1;status.setAttribute('role','status');
  header.append(heading,close);body.append(status);dialog.append(header,body);
  let busy=false;
  dialog.oncancel=event=>{if(busy)event.preventDefault();};
  dialog.onclose=()=>dialog.remove();
  const current=()=>dialog.open&&communityCurrent(account,space);
  const notify=message=>{status.textContent=message;status.focus();status.scrollIntoView({block:'nearest'});};
  const run=async(action,submit)=>{
    if(busy||!current())return;
    busy=close.disabled=true;dialog.setAttribute('aria-busy','true');
    status.textContent='Checking…';
    const controls=[...body.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
    for(const field of controls)field.disabled=true;
    try{
      await action();
      if(!current())dialog.close();
    }catch(error){
      if(!current())dialog.close();
      else if(submit&&error.code==='community_busy'){
        submit.textContent='Retry save';
        notify('This community is busy. Your changes are still here. Wait a moment, then choose Retry save.');
      }
      else notify(error.message||'Couldn’t confirm this change. Check your connection and try again.');
    }finally{
      busy=close.disabled=false;dialog.removeAttribute('aria-busy');
      for(const field of controls)field.disabled=false;
    }
  };
  const open=()=>{
    document.body.append(dialog);dialog.showModal();
  };
  return {body,dialog,run,current,open,notify,status};
}

export function communityMapDialog(account,rename=false,{type='personal',fromMapId=null,questionnaire=false,startOnMapId=null}={}){
  const c=account.controller,space=account.community;
  if(!communityCurrent(account,space)||!c.editor.beforeLeave()||!c.canLeaveComparison())return;
  const settingRevision=space.questionnaireSetting?.revision;
  if(questionnaire&&!communityQuestionnaireOffered(space))return c.message('New questionnaires are unavailable in this community.');
  const definition=questionnaire?questionnaireDefinition(space.questionnaireSetting.version):null;
  const sourceId=rename?c.activeMapId:startOnMapId||fromMapId;
  const source=c.workspace.maps.find(m=>m.id===sourceId&&!m.unavailable&&!m.deletedAt);
  const draft=source?.questionnaire?.status==='draft';
  if((rename||sourceId)&&(!source||(rename||startOnMapId)&&!c.canEditMap(source)||!rename&&draft))
    return c.message('This map is unavailable.');
  if(startOnMapId&&(!questionnaire||!canStartQuestionnaire(source)))return c.message('Choose an empty private map to start a questionnaire.');
  const expected=source&&communityMapRevision(account,source.id);
  // Only an owner receives the write revision. A reader must still confirm
  // any change to the visible wording, structure or attribution before copying.
  const reviewed=source&&source.ownerId!==space.membershipId?stableJSON(source):null;
  const panel=communityPanel(account,'community-map-dialog',questionnaire?questionnaireTitle(definition):rename?'Map name and sharing':source?'Copy a map':'Create a map');
  const {body,dialog,current,open,run}=panel;
  const form=communityEl('form'),name=communityEl('input'),kind=communityEl('select');
  const nameLabel=communityEl('label','Map name'),kindLabel=communityEl('label','Map type');
  name.id=nameLabel.htmlFor='community-map-name';name.required=true;name.maxLength=100;name.autocomplete='off';
  name.placeholder='My worldview';name.value=rename?source.name:source?source.name.slice(0,93)+' (copy)':'';
  kind.id=kindLabel.htmlFor='community-map-type';
  kind.append(new Option('Personal worldview','personal'),new Option('Authored reference map','reference'));
  kind.value=source?.mapType||type;kind.disabled=rename;
  const context=communityEl('section','','community-audience'),shared=rename&&source.visibility==='shared';
  context.append(communityEl('h3',communityMapAudience(space,rename?source:null)));
  if(questionnaire){
    if(startOnMapId)context.append(communityEl('p',source.name));
    context.append(communityEl('p',definition.description+' '+communityQuestionnaireSummary(definition)),
      communityEl('p','Starting saves a private draft. Skip any question and return later. Each answer becomes an editable node when you submit. You decide whether to share the map with this community.'));
  }else if(draft){
    context.append(communityEl('p','Your questionnaire draft is private. Finish it before sharing.'));
  }else if(rename){
    if(shared&&account.spaces?.testSpaces)context.append(communityEl('p',sharingNotice(account,source)));
    else{
      context.append(communityEl('p',shared?communityWithdrawal:'Your map stays private until you choose to share it.'));
      if(shared&&source.questionnaire)context.append(communityEl('p',communityAnswerNotice(source)));
    }
  }else{
    context.append(communityEl('p',source?'Your independent copy starts private. Editing it won’t change the original or record a co-sign.':
      'Your map starts private with three empty frames. You can share it with this community later.'));
    if(source?.questionnaire)context.append(communityEl('p','Copied answers keep their wording and notes. You can edit them independently of the questionnaire.'));
  }
  if(!startOnMapId)form.append(nameLabel,name);
  if(!questionnaire)form.append(kindLabel,kind);
  const save=communityEl('button',questionnaire?'Start questionnaire':rename?'Save name':source?'Create copy':'Create map','primary');
  save.id='community-map-save';save.type='submit';
  const actionName=save.textContent;
  form.addEventListener('input',()=>{
    if(save.textContent===actionName)return;
    save.textContent=actionName;panel.status.textContent='';
  });
  if(rename&&!draft){
    const share=communityShareAction(account,source,{panel});
    context.append(share);
    name.oninput=()=>{share.disabled=name.value.trim()!==source.name;};
  }
  form.append(save);body.append(context,form);
  // Retain generated map and node IDs over a lost response. A retry opens a
  // previously acknowledged private copy instead of creating a second one.
  let pending=null;
  form.onsubmit=event=>{
    event.preventDefault();
    save.textContent=actionName;
    const label=startOnMapId?source.name:name.value.trim(),mapType=questionnaire?'personal':kind.value;
    if(!label){name.setCustomValidity('Enter a map name.');name.reportValidity();return;}
    run(async()=>{
      let mapId;
      await account.commitCandidate(async workspace=>{
        if(!current())throw Error('Community access changed. Reopen the map.');
        if(!rename&&pending?.name===label&&pending.mapType===mapType){
          mapId=pending.id;
          if(workspace.maps.some(m=>m.id===mapId&&m.ownerId===space.membershipId&&(!questionnaire||m.questionnaire?.version===definition.version)))return {changes:[]};
        }
        if(questionnaire&&(!communityQuestionnaireOffered(account.community)||settingRevision!==account.community.questionnaireSetting.revision||
          definition.version!==account.community.questionnaireSetting.version))
          throw Error('Questionnaire settings changed. Close this window and check My maps.');
        if(source){
          const latest=workspace.maps.find(m=>m.id===sourceId&&!m.unavailable&&!m.deletedAt);
          if(rename&&latest?.name===label){mapId=latest.id;return {changes:[]};}
          if(!latest||communityMapRevision(account,sourceId)!==expected||reviewed!==null&&stableJSON(latest)!==reviewed)
            throw Error('This map changed or is no longer available. Close this window and review it again.');
          if(rename){
            mapId=sourceId;
            const value={...latest,name:label,revision:latest.revision+1,updatedAt:new Date().toISOString()};
            return {changes:[{kind:'map',id:mapId,expectedRevision:expected,value}]};
          }
          if(startOnMapId){
            mapId=sourceId;
            const value=startQuestionnaire(accountClone(latest),definition.version);
            value.revision++;value.updatedAt=new Date().toISOString();
            pending={name:label,mapType,id:mapId};
            return {changes:[{kind:'map',id:mapId,expectedRevision:expected,value}]};
          }
        }
        if(!pending||pending.name!==label||pending.mapType!==mapType){
          const candidate=accountClone(workspace);
          const map=createOwnedMap(candidate,{name:label,ownerId:space.membershipId,mapType,fromMapId:sourceId});
          map.visibility='private';
          if(questionnaire)startQuestionnaire(map,definition.version);
          const changes=[{kind:'map',id:map.id,value:map,expectedRevision:0}];
          for(const idea of candidate.ideas.slice(workspace.ideas.length))
            changes.push({kind:'idea',id:idea.id,value:idea,expectedRevision:0});
          const copySource=source?{mapId:source.id,fingerprint:await mapFingerprint(source)}:undefined;
          pending={name:label,mapType,id:map.id,changes,copySource};
        }
        mapId=pending.id;
        return {changes:pending.changes,copySource:pending.copySource};
      });
      if(!current())return;
      dialog.close();
      if(c.library.openMap(mapId)!==false&&questionnaire)c.questionnaire.open(mapId);
    },save);
  };
  name.addEventListener('input',()=>name.setCustomValidity(''));
  open();if(!startOnMapId){name.focus();if(source)name.select();}
}

// Sharing is a separate, explicit decision. Neither Enter in the name field
// nor a copied source's visibility can authorize publication.
export function communityShareAction(account,map,{panel=null,revision=communityMapRevision(account,map.id),after=null}={}){
  const space=account.community,shared=map.visibility==='shared';
  const button=communityButton(shared?'Make private':'Share…',async()=>{
    if(!communityCurrent(account,space)||map.questionnaire?.status==='draft')return;
    if(!shared){
      panel?.dialog.close();
      const confirm=communityPanel(account,'community-share-dialog','Share this map?');
      const context=communityEl('section','','community-audience');
      context.append(communityEl('h3',map.name),communityEl('p','Only me → '+space.name));
      const effect=communityEl('p',sharingNotice(account,map));effect.id='community-share-effect';
      const prior=communityEl('p',account.spaces?.testSpaces?testSpaceWithdrawal:'Members can keep independent copies. Each conversation stays between you and your comparison partner. Sharing can let that partner read earlier messages you saved for yourself.');
      prior.id='community-share-history';
      const publish=communityButton('Share with '+space.name,()=>confirm.run(async()=>{
        await account.setCommunityVisibility(map.id,'shared',revision);
        if(!confirm.current())return;
        confirm.dialog.close();
        if(after)return after();
        account.controller.message('Shared “'+map.name+'” with '+space.name+'.');
      }),'primary');
      publish.id='community-share-confirm';
      publish.setAttribute('aria-describedby',effect.id+' '+prior.id);
      confirm.body.append(context,effect,prior,publish);confirm.open();
      return;
    }
    const withdraw=async()=>{
      await account.setCommunityVisibility(map.id,'private',revision);
      if(!communityCurrent(account,space))return;
      if(after)return after();
      panel?.dialog.close();account.controller.message('“'+map.name+'” is private.');
    };
    if(panel)return panel.run(withdraw);
    button.disabled=true;
    try{await withdraw();}
    catch(error){if(communityCurrent(account,space))account.controller.message(error.message);}
    finally{button.disabled=false;}
  },'text-button');
  if(map.questionnaire?.status==='draft')button.hidden=true;
  if(!shared)button.setAttribute('aria-haspopup','dialog');
  button.dataset.returnKey='sharing:'+map.id;
  return button;
}

export function communitySharingReview(account){
  const space=account.community,c=account.controller;
  if(!communityCurrent(account,space))return;
  const panel=communityPanel(account,'sharing-review','Review sharing');
  const {current,body,notify,run,status}=panel;
  const content=communityEl('div','','sharing-content');
  body.append(content);
  function show(workspace,revisions){
    const maps=libraryMapOrder(workspace.maps.filter(m=>m.ownerId===space.membershipId&&m.visibility==='shared'&&!m.deletedAt&&!m.unavailable));
    content.replaceChildren(communityEl('h3',space.name),communityEl('p',account.spaces?.testSpaces?testSpaceNotice:communityNotice),
      communityEl('p',account.spaces?.testSpaces?testSpaceWithdrawal:communityWithdrawal),
      communityEl('h3',maps.length===0?'No shared maps':maps.length===1?'1 shared map':maps.length+' shared maps'));
    const list=communityEl('ul');list.setAttribute('role','list');
    for(const map of maps){
      const row=communityEl('li'),info=communityEl('div'),actions=communityEl('div');
      row.dataset.map=map.id;
      const count=[...map.nodes,...map.philosophyNodes||[]].filter(n=>n.parent!==null).length;
      info.append(communityEl('h4',map.name),communityEl('p',count===1?'1 node':count+' nodes'));
      if(map.questionnaire){
        const definition=questionnaireDefinition(map.questionnaire.version);
        info.append(communityEl('p',questionnaireTitle(definition)+' · '+(definition.scoring?'Answers, notes and any Compass point':'Answers and notes')));
      }
      const revision=revisions[accountKey('map',map.id)];
      const view=communityButton('Open map',()=>{
        if(!current())return;
        if(c.editor.hasDraft()||c.workspaceDirty||account.saving||account.blocked||account.loading)
          return notify('Finish your edit or save before opening another map.');
        if(communityMapRevision(account,map.id)!==revision)return notify('Refresh your maps before opening this map.');
        panel.dialog.close();c.library.openMap(map.id);
      });
      const withdraw=communityShareAction(account,map,{revision,panel,after:()=>{
        if(!current())return;
        show(c.workspace,account.revisions);notify('“'+map.name+'” is private.');
      }});
      for(const button of [view,withdraw])button.setAttribute('aria-label',button.textContent+' — '+map.name);
      actions.append(view,withdraw);row.append(info,actions);list.append(row);
    }
    if(maps.length)content.append(list);
    else content.append(communityEl('p','Only you can see your private maps in this community.'));
  }
  const read=()=>run(async()=>{
    const data=await account.request('/api/workspace');
    if(!current()||data.actor.id!==space.membershipId)throw Error('Community access changed. Reopen your maps.');
    status.textContent='';show(data.workspace,data.revisions);
  });
  content.append(communityButton('Check again',read));
  panel.open();read();
}
