import {moderationButton} from './moderation-ui.mjs';
// Safety controls are account-only. They never become part of map state,
// comparison history, local files or workspace downloads.
export function installMemberSafety(account,menu){
  const c=account.controller;
  const el=(tag,text='',id='')=>{
    const node=document.createElement(tag);node.textContent=text;if(id)node.id=id;return node;
  };
  const button=(text,fn,id='')=>{
    const node=el('button',text,id);node.type='button';node.onclick=fn;return node;
  };
  const trigger=button('Safety',()=>open(),'member-safety');
  trigger.setAttribute('aria-haspopup','dialog');trigger.hidden=true;menu.prepend(trigger);
  let settings;
  function session(info){
    settings=info.safety;trigger.hidden=!settings;
  }
  function add(host,target,source){
    if(!settings||account.facilitator?.context||!account.actor)return;
    const node=target.kind==='node';
    const record=source||(node?c.workspace.maps.find(m=>m.id===target.mapId):c.workspace.discussions.find(r=>r.id===target.id));
    if(!record||(node?record.visibility!=='shared'||record.unavailable:record.status!=='active'))return;
    const id=node?record.ownerId:record.authorId;
    if(!id||id===account.actor.id)return;
    const action=button('Report or block',()=>{
      const person=c.workspace.participants.find(p=>p.id===id);
      if(person&&person.id!==account.actor?.id)open(person,target);
    });
    action.className='member-safety-action text-button';
    action.setAttribute('aria-haspopup','dialog');
    host.append(action);
  }
  function open(member=null,target=null){
    if(!c.ready||!account.actor||account.facilitator?.context||!settings||document.getElementById('member-safety-dialog'))return;
    const actorId=account.actor.id,epoch=account.facilitator?.epoch;
    const dialog=el('dialog','','member-safety-dialog'),header=el('header'),title=el('h2','','safety-title');
    const close=button('Close',()=>dialog.close(),'safety-close'),content=el('div','','safety-content');
    const status=el('p','','safety-status');
    dialog.className='account-settings-dialog';dialog.setAttribute('aria-labelledby',title.id);
    title.tabIndex=-1;title.autofocus=true;status.tabIndex=-1;status.setAttribute('role','status');
    header.append(title,close);dialog.append(header,status,content);document.body.append(dialog);
    let busy=false,submitted=false;
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=event=>{if(busy)event.preventDefault();};
    dialog.showModal();
    const current=()=>dialog.open&&c.ready&&account.actor?.id===actorId&&account.facilitator?.epoch===epoch&&!account.facilitator?.context;
    const clean=()=>!account.saving&&!account.loading&&!account.blocked&&!c.workspaceDirty&&!c.editor.hasDraft()&&!c.comparisonDirty&&!c.discussion?.dirty&&!c.argument?.dirty&&!c.library.definitions?.dirty;
    function page(heading,...children){
      title.textContent=heading;content.replaceChildren(...children);status.textContent='';
      title.focus({preventScroll:true});dialog.scrollTop=0;
    }
    function notify(text){status.textContent=text;status.focus();dialog.scrollTop=0;}
    function actions(...controls){const group=el('div');group.className='safety-actions';group.append(...controls);return group;}
    function primary(text,fn,id){const b=button(text,fn,id);b.className='primary';return b;}
    const request=(command,input={})=>account.request('/api/safety/'+command,{actorId,...input});
    async function run(task,update,mutating=false){
      if(busy||!current())return;
      busy=true;close.disabled=mutating;dialog.setAttribute('aria-busy','true');content.inert=true;
      status.textContent=mutating?'Saving…':'Checking…';
      try{
        const result=await task();
        if(current())update(result);
      }catch(error){
        if(current())notify(error.status?error.message:'Could not confirm the result. Check your connection and try again.');
      }finally{
        busy=false;close.disabled=false;content.inert=false;dialog.removeAttribute('aria-busy');
        if(dialog.open&&!current())dialog.close();
      }
    }
    function blockButton(person){
      return button('Block…',()=>confirmBlock(person,true,member?choices:manage),'safety-block');
    }
    function choices(){
      const item=target.kind==='node'?'node':'message';
      page('Report or block',el('h3',member.name),
        el('p','A report flags this '+item+' for the Harmonious admin because of a concern such as harassment or exposed private information.'),
        el('p',settings.reporting?'You’ll see what the admin would receive. If the report is about the admin, you’ll be asked separately before sending it to them.':'Reporting is off. You can preview a report, but no one will receive it.'),
        el('p','Blocking stops contact across all maps. You can block someone without making a report.'),
        actions(button(settings.reporting?'Report':'Prepare report',()=>compose(),'safety-report'),blockButton(member)));
    }
    function confirmBlock(person,blocked,back){
      const label=blocked?'Block':'Unblock';
      const confirm=primary(label,()=>{
        if(!clean())return notify('Finish or cancel your current edit and wait for it to save before changing this setting.');
        run(()=>request('block',{targetId:person.id,blocked}),result=>{
          if(result.blocked!==blocked)return notify('Check Safety to confirm this change.');
          // Discard cached routes and stale conversation panels only after
          // the server acknowledges the block and the editor is clean.
          if(!clean())return notify('Setting saved. Finish your edit, then reload to refresh your maps.');
          history.replaceState(null,'',location.pathname+location.search+'#library=maps');
          location.reload();
        },true);
      },blocked?'safety-confirm-block':'safety-confirm-unblock');
      page(label+' '+person.name+'?',
        el('p',blocked?'You’ll stop seeing each other’s maps, conversations and alerts. Neither of you can start a comparison, reply or co-sign with the other.':'You may see each other’s shared maps and earlier conversations again. If either person still has a block in place, it remains in effect.'),
        el('p',blocked?'Copies and downloads stay available. The admin can still inspect shared maps and submitted reports. Any facilitation between you will end.':'Earlier alerts won’t return as unread. Facilitator access needs fresh permission.'),
        el('p',blocked&&settings.reporting&&!submitted?'If you want to report an item, do that before blocking. Your map library will reopen.':'Your map library will reopen.'),actions(button('Cancel',back),confirm));
    }
    function compose(previous={}){
      const reason=el('select','','safety-reason'),note=el('textarea','','safety-note');
      const prompt=el('option','Choose a reason');prompt.value='';reason.append(prompt);
      for(const label of ['Harassment','Threats','Private information','Spam','Other'])reason.append(el('option',label));
      reason.value=previous.reason||'';note.value=previous.note||'';note.maxLength=500;note.rows=3;
      const why=el('label','Reason');why.htmlFor=reason.id;
      const details=el('label','Additional context (optional, 500 characters)');details.htmlFor=note.id;
      const review=primary('Preview report',()=>{
        if(!reason.value){notify('Choose a reason first.');reason.focus();return;}
        const input={target,reason:reason.value,note:note.value};
        run(()=>request('preview',input),data=>{
          if(data.evidence?.author?.id!==member.id)return notify('This item changed. Refresh your maps.');
          preview(input,data);
        });
      },'safety-preview');
      page('Prepare report',el('p','Leave out unnecessary private details. Harmonious uses your note to prepare the preview. '+(settings.reporting?'Only submit when you’re ready for review.':'Submitting reports is currently off.')),
        why,reason,details,note,actions(button('Back',choices),review));
    }
    function evidenceCard(evidence,preview=false){
      const card=el('article','',preview?'safety-evidence':'');card.className='safety-evidence';
      card.append(el('small',evidence.target.kind==='node'?'Map node':'Conversation entry'),
        el('h3',evidence.title),el('p','By '+evidence.author.name));
      if(evidence.text)card.append(el('blockquote',evidence.text));
      card.append(el('strong',evidence.reason),el('p','Reported by '+evidence.reporter.name));
      if(evidence.note)card.append(el('p',evidence.note));
      const ids=el('details');ids.append(el('summary','Included identifiers'));
      ids.append(el('p','Reporter ID '+evidence.reporter.id),el('p','Author ID '+evidence.author.id));
      if(evidence.target.kind==='node')ids.append(el('p','Map ID '+evidence.target.mapId),el('p','Node ID '+evidence.target.nodeId));
      else ids.append(el('p','Message ID '+evidence.target.id));
      card.append(ids);return card;
    }
    function preview(input,data){
      const {evidence,proof,enabled,direct}=data;
      const controls=actions(button('Edit',()=>compose(input)));
      const send=()=>run(()=>request('report',{...input,proof,...(direct?{sendToAuthor:true}:{})}),result=>{
          if(!result.submitted)return notify('The report could not be confirmed.');
          submitted=true;
          page('Report sent',el('p','Your report is in the admin’s private inbox. You can also block '+member.name+'.'),actions(blockButton(member)));
          notify('Report submitted.');
        },true);
      if(direct){
        controls.append(primary('Check recipient',()=>{
          page('Send directly to the person you’re reporting?',
            el('strong',evidence.author.name+' is the Harmonious admin and the only recipient.'),
            el('p','They will see your display name, account ID, the item, your reason and any note. No one else will review it.'),
            el('p','You can close this window or block them without sending anything.'),
            actions(button('Back',()=>preview(input,data)),blockButton(member),primary('Send directly to '+evidence.author.name,send,'safety-submit')));
        },'safety-check-recipient'));
      }else if(enabled)controls.append(primary('Submit report',send,'safety-submit'));
      page('Preview report',el(direct?'strong':'p',direct?'You’re reporting the admin. The person you’re reporting would receive this directly, including your identity.':
        enabled?'Only the Harmonious admin will receive this report. It includes both display names and the item and account IDs.':'The admin can’t receive this report. This preview won’t be submitted.'),
        evidenceCard(evidence,true));
      if(enabled)content.append(el('p','Reports leave the inbox after 30 days, when removed or when either account closes. This service is not for emergencies.'));
      content.append(controls);
    }
    function memberSearch(){
      // Search only the names and shared maps already visible to this account.
      const section=el('details'),label=el('label','Member name'),search=el('input','','safety-search');
      const count=el('p'),results=el('div','','safety-matches');
      count.setAttribute('role','status');label.htmlFor=search.id;search.type='search';search.autocomplete='off';
      section.append(el('summary','Block a member'),label,search,count,results);
      search.oninput=()=>{
        const query=search.value.trim().toLowerCase();
        count.textContent='';results.replaceChildren();
        if(!query)return;
        const people=c.workspace.participants.filter(p=>p.id!==actorId&&p.name.toLowerCase().includes(query));
        if(!people.length)count.textContent='No matching members.';
        if(people.length>10)count.textContent='Showing 10 matches. Enter more of the name to narrow the list.';
        for(const person of people.slice(0,10)){
          const shared=c.workspace.maps.find(m=>m.ownerId===person.id&&!m.unavailable&&m.visibility==='shared');
          const info=el('div'),b=button('Block…',()=>confirmBlock(person,true,manage));
          const detail=shared?.name||'Account ending in '+person.id.slice(-6);
          info.append(el('strong',person.name),el('p',detail));
          b.setAttribute('aria-label','Block '+person.name+' · '+detail);
          results.append(actions(info,b));
        }
      };
      return section;
    }
    function manage(){
      page('Safety',el('h3','Blocked members'));
      run(()=>request('list'),data=>{
        status.textContent='';
        if(!data.blockedMembers.length)content.append(el('p','You haven’t blocked anyone.'));
        for(const person of data.blockedMembers){
          const b=button('Unblock…',()=>confirmBlock(person,false,manage));b.className='safety-unblock';
          b.setAttribute('aria-label','Unblock '+person.name);content.append(actions(el('strong',person.name),b));
        }
        content.append(memberSearch(),el('p','Choose Report or block on a shared node or a conversation entry. To silence alerts for just one comparison, use Mute in Activity.'));
        if(data.reviewer)content.append(el('h3','Admin'),actions(button('Review reports',()=>queue(),'safety-queue'),
          moderationButton({el,button,actions,run,request,page,content,status,manage})));
      });
    }
    function queue(after=null){
      page('Review reports',after?button('First page',()=>queue()):button('Back',manage));
      run(()=>request('queue',after?{after}:{}),data=>{
        status.textContent='';
        if(!data.items.length)content.append(el('p',after?'No more reports.':'No reports awaiting review.'));
        for(const item of data.items){
          const card=evidenceCard(item.evidence);
          if(item.direct)card.prepend(el('strong','About you · sent directly with permission'));
          const resolve=button(item.direct?'Acknowledge…':'Resolve…',()=>{
            const confirm=primary(item.direct?'Acknowledge and remove':'Resolve and remove',()=>run(()=>request(item.direct?'acknowledge':'resolve',{id:item.id}),()=>{
              page('Report removed',button('Return to queue',()=>queue(after)));
            },true),'safety-confirm-resolve');
            page(item.direct?'Acknowledge this report about you?':'Resolve this report?',el('p','This permanently removes the report. It won’t change either account or send a message.'),
              evidenceCard(item.evidence),actions(button('Cancel',()=>queue(after)),confirm));
          });
          resolve.className='safety-resolve';
          card.append(el('p',new Date(item.createdAt).toLocaleString()),resolve);content.append(card);
        }
        if(data.more){
          const {id,createdAt}=data.items.at(-1);
          content.append(button('Next page',()=>queue({id,createdAt})));
        }
      });
    }
    if(member)choices();else manage();
  }
  return {add,session};
}
