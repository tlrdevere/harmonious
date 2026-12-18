// This function runs only inside the offline fictional walkthrough.
function openPhaseSevenExample(controller,pair,actorLabel,actorSelect){
  const ws=controller.workspace,d=controller.discussion;
  const [alex,blair]=ws.maps.map(m=>m.ownerId);
  const node={type:'node',mapId:ws.maps[1].id,nodeId:'sample-blair-action'};
  // Opening a file can generate the entire sample in one millisecond.
  // Give each fictional turn a distinct time so checks read in order.
  const started=Date.now()-15*60_000;
  function add(author,action,mode,options,body,{parent,replyTo,placement}={}){
    const target=parent?{type:'entry',entryId:parent.id}:node;
    const record=makeDiscussion(ws,{kind:'interaction',comparisonId:pair.id,action,body,target,
      interaction:{mode,options,...(replyTo?{replyTo:{entryId:replyTo.id,version:replyTo.version},placement}:{})}},author);
    record.createdAt=record.updatedAt=new Date(started+ws.discussions.length*60_000).toISOString();
    ws.discussions.push(record);
    return record;
  }
  add(alex,'disagree','compare',[],'I prefer adding an evening meeting while keeping the daytime one.');
  const first=add(alex,'request_explanation','inquiry',['understanding'],'You want to change the meeting time every week.');
  add(blair,'respond','inquiry',['partly_accurate'],'Once a month, so people can plan ahead.',{parent:first});
  const second=add(alex,'request_explanation','inquiry',['understanding'],'You want to alternate months. One month we meet during the day, the next in the evening.');
  add(blair,'respond','inquiry',['accurate'],'That’s right.',{parent:second});
  const dispute=add(alex,'dispute','argument',['consequences'],'Would people who can only attend in the evening miss half the decisions?');
  function reply(author,body,replyTo,placement='right'){
    return add(author,'respond','argument',['reply'],body,{parent:dispute,replyTo,placement});
  }
  const discussion=reply(blair,'We could take written comments for a week before each vote.',dispute);
  const question=reply(alex,'Who will read the comments before the vote?',discussion);
  const last=reply(blair,'The chair could share a summary with everyone.',question);
  reply(alex,'Could members also call in?',discussion,'below');
  validateWorkspace(ws);
  controller.renderComparison();
  const bar=document.createElement('div');
  bar.id='phase-seven';bar.setAttribute('role','region');bar.setAttribute('aria-label','Fictional walkthrough');
  const intro=document.createElement('span');intro.textContent='Fictional discussion · Reload to reset';
  const controls=document.createElement('div');
  const jump=(text,run)=>{
    const button=document.createElement('button');button.type='button';button.textContent=text;
    button.onclick=()=>{
      if(controller.mode!=='compare'||d.thread()?.id!==pair.id){
        if(!controller.editor.beforeLeave()||!controller.canLeaveComparison())return;
        controller.showMode('compare');controller.openComparisonPair(comparisonPairKey(pair));
      }
      run();
    };
    controls.append(button);
    return button;
  };
  function understanding(){
    if(d.revealInteraction(second.id)){
      d.interactions.showPanel(true);
      requestAnimationFrame(()=>{
        const section=d.host.querySelector('.understanding-review');
        if(!section)return;
        section.tabIndex=-1;section.focus({preventScroll:true});
        section.scrollIntoView({block:controller.presentation?.outline?'center':'start'});
      });
    }
  }
  async function argument(){
    if(!d.host.hidden&&!d.close({focus:false}))return;
    if(!await d.dialogue.open(node,{entry:last.id}))return;
    controller.presentation?.schedule();
  }
  jump('Understanding',understanding);
  jump('Argument',argument);
  const actor=document.createElement('div');actor.append(actorLabel,actorSelect);
  bar.append(intro,controls,actor);document.body.prepend(bar);
  controller.message();
  requestAnimationFrame(understanding);
}
