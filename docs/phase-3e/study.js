// Self-contained design study. Every map, member and conversation is fictional.
const $ = id => document.getElementById(id);
const icons = {
  plus:'M12 5v14M5 12h14',
  next:'m9 6 6 6-6 6',
  back:'M20 12H4m7-7-7 7 7 7',
  arrow:'M4 12h16m-7-7 7 7-7 7',
  bell:'M4 17c2-3 2-5 2-8a6 6 0 0 1 12 0c0 3 0 5 2 8ZM10 20q2 2 4 0',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  compass:'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0Zm-6-4-2 6-6 2 2-6Z',
  map:'M12 8v4H5v4m7-4h7v4M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0m14 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  chat:'M20 12a8 8 0 0 1-8 8 11 11 0 0 1-4-.8L3 21l1.8-5A8.5 8.5 0 1 1 20 12ZM8 10h8m-8 4h5',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14',
  lock:'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  people:'M10 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm-9 12a6 6 0 0 1 12 0m2-15a3 3 0 0 1 0 6m1 3q6 0 6 6',
  phone:'M6 2h12v20H6Zm5 17h2',
  close:'M6 6l12 12M6 18 18 6',
};
const icon = name => `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
const mine = [
  {name:'My worldview', type:'U.S. questionnaire', when:'Today', shared:false,
    nodes:['I work until six most evenings.', 'Everyone has time to learn.', 'Offer more evening classes.']},
  {name:'Our neighborhood', type:'From scratch', when:'Yesterday', shared:true,
    nodes:['The library closes before my shift ends.', 'More neighbors can use the library.', 'Try longer hours twice a week.']},
  {name:'Work and care', type:'From scratch', when:'Dec 8', shared:false,
    nodes:['My shifts change each week.', 'Families can make plans together.', 'Publish schedules a month ahead.']},
];
const shared = [
  {name:'My worldview', owner:'Maya Chen', xy:[-4,-3],
    nodes:['The library closes at five.', 'Everyone can borrow a book after work.', 'Keep the library open two evenings a week.']},
  {name:'My worldview', owner:'Sam Rivera', xy:[-4,-3],
    nodes:['Rent has gone up.', 'People can stay near their families.', 'Allow more homes near transit.']},
  {name:'Learning together', owner:'Alex Singh',
    nodes:['Tutoring costs money.', 'More children can get help with homework.', 'Start a volunteer tutoring circle.']},
  {name:'Local decisions', owner:'Ellis Park', xy:[4,4],
    nodes:['Town meetings are held at noon.', 'More residents can take part.', 'Rotate meeting times.']},
  {...mine[1], owner:'Jordan Lee (you)', xy:null},
];
const pairs = [
  {own:1, other:0, question:'Which evenings would help most?', answer:'I’d start with Tuesday and Thursday. A lot of us work past closing on those days.'},
  {own:0, other:2, question:'When would people be free to volunteer?', answer:'I could help after dinner on Wednesdays.'},
];
const notes = {
  create:['Create a map','In Harmonious, this opens the map form. New maps start private. Sharing is a separate choice.'],
  start:['Start from scratch','This would open your private map in the editor. You can return to Explore at any time.'],
  quiz:['U.S. questionnaire','In Harmonious you’d see the first question here. Answers are saved as a private draft. You can come back later and review them before submitting.'],
  pods:['Pods','This opens the existing list of derived pods. Choose a map and people to see which nodes they have co-signed.'],
  book:['Philosophy bank','This opens the existing collection of definitions and your Philosophy answers.'],
  activity:['Activity','Updates and alerts stay here. An alert takes you to the original item. Opening a list of conversations leaves your alerts alone.'],
  account:['Jordan Lee','This is where you would find your display name, account tools and sign out. This sample has no connection to a real account.'],
  compare:['Open comparison','The full comparison would open with these two maps. You can move between Compare and Argument for a proposal there.'],
  make:['Create comparison','Harmonious would ask you to confirm this new pair. Your map keeps its current visibility. This walkthrough stops before creating anything.'],
  reply:['Reply to this question','In the conversation you can write a reply, refer to an existing node or add a new one to your map. This study stops before editing or sending.'],
};
let option = 'a';
let fresh = false;
let stack = [];
let state;
const landing = () => option === 'a' ? 'home' : 'maps';
const titles = {home:'Map Library', maps:'My maps', explore:'Explore maps', pairs:'Comparisons', inbox:'Conversations', source:'shared map', own:'my map', choose:'map selection', topics:'conversations', thread:'conversation'};
function btn(label, action, cls='secondary', extra='') {
  return `<button class="${cls}" data-do="${action}" ${extra}>${label}</button>`;
}
function init(page, data={}) {return {page, query:'', mode:'list', point:'', ...data};}
function go(page, data={}, root=false) {
  if (root) stack=[];
  else stack.push({...state, scroll:window.scrollY, focusKey:document.activeElement?.dataset.do});
  state=init(page,data);
  render();
}
function back() {
  if (!stack.length) return go(landing(),{},true);
  state=stack.pop();
  render(true);
}
function trail() {
  return stack.length ? btn(icon('back')+'Back to '+titles[stack.at(-1).page], 'back', 'link back') : '';
}
function header() {
  const nav = option === 'a'
    ? [['home','Map Library'],['maps','Maps'],['pairs','Comparisons'],['pods','Pods']]
    : [['maps','My maps'],['explore','Explore'],['pairs','Comparisons'],['inbox','Conversations']];
  const path = [state,...stack.slice().reverse()];
  let active=path.find(s=>nav.some(([id])=>id===s.page))?.page || landing();
  if (state.page==='own') active='maps';
  if (state.page==='topics' || state.page==='thread' || state.cited) active=option==='a'?'pairs':'inbox';
  if (option==='a' && (state.page==='explore' || state.page==='source' && stack.at(-1)?.page==='explore')) active='home';
  return `<div class="mast wrap">
    ${btn('<img src="../phase-3a/assets/logo.webp" alt="">Harmonious','root-'+landing(),'brand')}
    <nav aria-label="Workspace">${nav.map(([id,name])=>btn(name,'root-'+id,'nav-link',id===active?'aria-current="page"':'')).join('')}</nav>
    <div class="tools">${option==='b'?btn('More','more','plain'):''}
    ${btn(icon('bell'),'note-activity','bare','aria-label="Activity"')}
    ${btn('<span>JL</span>','note-account','account','aria-label="Jordan Lee, account"')}</div>
    </div>`;
}
const createBtn = () => btn(icon('plus')+'Create map','note-create','primary');
const exploreBtn = () => btn(icon('compass')+'Explore maps','explore');
function heading(name,action='',eyebrow='') {
  return `<div class="heading"><div>${eyebrow?`<div class="eyebrow">${eyebrow}</div>`:''}<h1 tabindex="-1">${name}</h1></div>${action}</div>`;
}
function mapMark(i) {
  return `<span class="mark color-${i%3}">${icon('map')}</span>`;
}
function ownRow(m,i,pick=false) {
  const text = m.shared?'Shared':'Private';
  return `<div class="row">
    ${mapMark(i)}<div class="grow"><strong>${m.name}</strong>
    <small>${m.type} · ${m.when}${i===0?' · Last opened':''}</small></div>
    <span class="badge">${icon(m.shared?'people':'lock')}${text}</span>
    ${btn((pick?'Choose':'Open')+icon('next'),(pick?'pick-':'own-')+i, 'link',`aria-label="${pick?'Choose':'Open'} ${m.name}"`)}
    </div>`;
}
function pairName(i) {
  const p=pairs[i], m=shared[p.other];
  return `<div class="grow"><strong>${mine[p.own].name} &amp; ${m.name}</strong><small>You and ${m.owner}</small></div>`;
}
function pairCard(i,inbox=false) {
  return `<div class="pair">${pairName(i)}<div class="actions">
    ${btn(icon('chat')+(inbox?'View conversations':'Conversations'),'topics-'+i,inbox?'primary':'secondary')}
    ${inbox?'':btn('Open comparison'+icon('arrow'),'note-compare','primary')}</div></div>`;
}
function newMember() {
  return `${heading(option==='a'?'Map Library':'My maps')}
    <div class="welcome panel"><div class="eyebrow">Your first map</div><h2>Start with a questionnaire</h2>
    <p>The U.S. pilot has 12 core statements and 18 optional ones. Pause whenever you like. Review your answers, then turn them into a private map you can edit and share when you’re ready.</p>
    <div class="actions">${btn('Start U.S. questionnaire'+icon('arrow'),'note-quiz','primary')}${btn('Start from scratch','note-start')}</div></div>
    <div class="subrow"><p>Want to look around first?</p>${exploreBtn()}</div>
    ${option==='a'?bookLink():''}`;
}
function bookLink() {
  return btn(icon('book')+'Philosophy bank'+icon('next'),'note-book','link book-link');
}
function home() {
  if (fresh) return newMember();
  return `${heading('Map Library',createBtn())}
    <div class="columns">
      <section><div class="subrow"><h2>My maps</h2>${btn('View all maps'+icon('arrow'),'maps','link')}</div>
      <div class="panel">${mine.slice(0,2).map((m,i)=>ownRow(m,i)).join('')}</div></section>
      <section class="feature">${icon('compass')}<h2>Explore maps</h2>
      <p>Find a shared worldview by name or see where maps meet on the compass.</p>
      ${btn('Explore maps'+icon('arrow'),'explore','light')}</section>
    </div>
    <div class="subrow"><h2>Recent comparison</h2>${btn('View all comparisons'+icon('arrow'),'pairs','link')}</div>
    <div class="panel">${pairCard(0)}</div>
    ${bookLink()}`;
}
function resultsShell(label) {
  return `<label class="search">${icon('search')}<input type="search" id="search" aria-label="${label}" placeholder="${label}" autocomplete="off"></label>
    <div id="results"></div>`;
}
function maps(pick=false) {
  if (fresh) return newMember();
  return `${trail()}${heading(pick?'Choose your map':'My maps',pick?'':createBtn())}
    ${pick?`<p class="intro">Compare with <strong>${shared[state.id].name}</strong> by ${shared[state.id].owner}. Comparing keeps your map’s current visibility.</p>`:''}
    ${resultsShell('Search my maps')}
    ${!pick && option==='a'?`<div class="subrow"><p>Looking for someone else’s map?</p>${exploreBtn()}</div>`:''}`;
}
function sharedRow(m,i) {
  const own = i===4;
  return `<div class="row result">${mapMark(i)}<div class="grow"><strong>${m.name}</strong><small>${m.owner}${state.mode==='compass'?` · Economic ${m.xy[0]}, social ${m.xy[1]}`:''}</small></div>
    <div class="actions">
      ${btn((own?'Open my map':'Read map')+icon('next'),own?'own-1':'source-'+i,'link')}
      ${!own && !fresh?btn('Compare with my map','choose-'+i):''}
    </div></div>`;
}
function plot(list) {
  const groups=new Map();
  for(const m of list) {
    const key=m.xy.join(',');
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(m);
  }
  return `<div class="plot"><span>Authoritarian +10</span>
    <div class="graph">${[...groups].map(([key,group])=>{
      const [x,y]=group[0].xy;
      return btn(group.length,'point-'+key,'point',`style="left:${50+x*5}%;top:${50-y*5}%" aria-label="${group.length} ${group.length===1?'map':'maps'} at economic ${x}, social ${y}" aria-pressed="${state.point===key}"`);
    }).join('')}</div>
    <span class="west">Economic left −10</span><span class="east">Economic right +10</span>
    <span>Libertarian −10</span></div>`;
}
function results() {
  const exploring=state.page==='explore', plotted=exploring && state.mode==='compass';
  const data=exploring?(fresh?shared.slice(0,-1):shared):mine;
  const matches=data.filter(m=>[m.name,m.owner || ''].join(' ').toLowerCase().includes(state.query.toLowerCase().trim()));
  const points=matches.filter(m=>m.xy);
  const list=plotted?points.filter(m=>!state.point||state.point===m.xy.join(',')):matches;
  const count=list.length+' '+(list.length===1?'map':'maps');
  const fallback=plotted?'No plotted maps found. Try List to include maps without scores.':'No maps match your search.';
  const rows=list.map(m=>exploring?sharedRow(m,shared.indexOf(m)):ownRow(m,mine.indexOf(m),state.page==='choose')).join('');
  $('results').innerHTML=`${plotted?plot(points):''}
    <div class="subrow"><div class="eyebrow">${count}${state.point?' at this point':''}</div>
    ${state.point?btn('All plotted maps','clear-point','link'):''}</div>
    <div class="panel">${rows||`<div class="empty"><p>${fallback}</p>${plotted?btn('Show List','mode-list'):btn('Clear search','clear')}</div>`}</div>`;
  $('announce').textContent=count;
}
function explore() {
  const modes=[['list','List'],['compass','Compass']].map(([id,title])=>btn(title,'mode-'+id,'switch',`aria-pressed="${state.mode===id}"`));
  return `${trail()}${heading('Explore maps',`<div class="modes" role="group" aria-label="Explore views">${modes.join('')}</div>`)}
    <p class="intro">${state.mode==='list'?'Browse maps shared with members of this beta.':'Select a point or a map below. Only shared maps with enough ratings on both axes appear here. List includes maps without scores.'}</p>
    ${resultsShell('Search by map or owner name')}`;
}
function outline(own) {
  const m=(own?mine:shared)[state.id];
  const label = own ? 'Your map · '+(m.shared?'Shared':'Private') : 'Shared by '+m.owner;
  return `${trail()}${heading(m.name,own||fresh?'':btn('Compare with my map','choose-'+state.id,'primary'),label)}
    <div class="subrow"><h2>Outline</h2><small>Sample nodes</small></div>
    <div class="panel">${m.nodes.map((node,i)=>`<div class="node ${state.cited && i===0?'focus-node':''}"><div class="eyebrow"><i class="dot color-${i}"></i>${['Status Quo','Goal','Transformative Action'][i]}</div><strong>${node}</strong></div>`).join('')}</div>
    ${!own&&fresh?`<div class="subrow"><p>To compare maps, start one of your own.</p>${btn('Start my map','root-'+landing(),'primary')}</div>`:''}`;
}
function comparisons(inbox=false) {
  return `${trail()}${heading(inbox?'Conversations':'Comparisons',inbox?'':exploreBtn())}
    <p class="intro">${inbox?'Choose a comparison to see the conversations on its nodes and connections.':'Return to a pair of maps or choose a shared map to compare with yours.'}</p>
    <div class="panel">${fresh?`<div class="empty"><h2>No comparisons yet</h2><p>Start your own map to compare it with someone else’s.</p>${btn('Start my map','root-'+landing(),'primary')}</div>`:pairs.map((_,i)=>pairCard(i,inbox)).join('')}</div>`;
}
function topics() {
  const p=pairs[state.id], m=shared[p.other];
  return `${trail()}${heading('Conversations',btn('Open comparison','note-compare'))}
    <div class="panel"><div class="pair">${pairName(state.id)}</div>
      <div class="node"><div class="eyebrow"><i class="dot color-2"></i>${m.owner} · Transformative Action</div><h2>${m.nodes[2]}</h2>
      ${btn(icon('chat')+p.question+icon('next'),'thread-'+state.id,'conversation')}</div></div>`;
}
function thread() {
  const p=pairs[state.id], m=shared[p.other];
  return `${trail()}${heading('Conversation','','You and '+m.owner)}
    <div class="panel"><div class="node"><div class="eyebrow"><i class="dot color-2"></i>${m.owner} · Transformative Action</div><h2>${m.nodes[2]}</h2></div>
    <div class="node"><strong>You</strong><p>${p.question}</p></div>
    <div class="node"><strong>${m.owner}</strong><p>${p.answer}</p>
    ${btn(`<span><small>Referenced node · ${m.owner}</small>${m.nodes[0]}</span>`+icon('next'),'cite-'+p.other,'conversation')}</div></div>
    <div class="subrow">${btn('Reply','note-reply','primary')}</div>`;
}
function modal(title,body) {
  $('sheet').innerHTML=`<div class="subrow"><h2 id="sheet-title">${title}</h2>${btn(icon('close'),'dismiss','bare','aria-label="Close"')}</div>${body}`;
  $('sheet').showModal();
}
function pick(i) {
  const j=pairs.findIndex(p=>p.other===state.id && p.own===i);
  const m=shared[state.id];
  modal(j>=0?'Saved comparison':'New comparison',`<p>${mine[i].name} (you) and ${m.name} (${m.owner})</p>
    <p>${j>=0?'You already have this pair. Pick up where you left off.':'Your map stays '+(mine[i].shared?'shared':'private')+'. This step would create a comparison.'}</p>
    <div class="actions">${j>=0?btn('Conversations','topics-'+j)+btn('Open comparison','note-compare','primary'):btn('Create comparison','note-make','primary')}</div>`);
}
const pages={home, maps, explore, pairs:comparisons, inbox:()=>comparisons(true), source:()=>outline(false),
  own:()=>outline(true), choose:()=>maps(true), topics, thread};
function render(restore=false, focus=true) {
  $('top').innerHTML=header();
  $('page').innerHTML=`<div class="wrap content">${pages[state.page]()}</div>`;
  if ($('search')) {
    $('search').value=state.query;
    results();
  }
  if (!focus) return;
  const previous=restore && state.focusKey && Array.from($('stage').querySelectorAll('button')).find(b=>b.dataset.do===state.focusKey);
  (previous||document.querySelector('h1')).focus({preventScroll:true});
  window.scrollTo(0,restore?state.scroll:0);
}
document.addEventListener('input',e=>{
  if (e.target.id==='search') {
    state.query=e.target.value;
    state.point='';
    results();
  }
});
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-do]');
  if (!button) return;
  const [act,id]=button.dataset.do.split(/-(.*)/);
  if ($('sheet').open) $('sheet').close();
  switch(act) {
    case 'dismiss': return;
    case 'note': return modal(notes[id][0],`<p>${notes[id][1]}</p>${btn('Return to study','dismiss','primary')}`);
    case 'more': return modal('More',btn('Pods','note-pods')+bookLink());
    case 'root': return id==='pods'?modal(notes.pods[0],`<p>${notes.pods[1]}</p>`):go(id,{},true);
    case 'back': return back();
    case 'mode':
      state.mode=id;
      state.point='';
      render(false,false);
      return document.querySelector('[data-do="mode-'+id+'"]').focus();
    case 'point': case 'clear':
      state.point=act==='point'?id:'';
      if (act==='clear'&&!id) state.query=$('search').value='';
      results();
      return (document.querySelector('[data-do="clear-point"]') || $('search')).focus();
    case 'pick': return pick(Number(id));
    case 'cite': return go('source',{id:Number(id),cited:true});
    default: go(act,{id:Number(id)});
  }
});
function switchTo(next) {
  if (next===option) return;
  option=next;
  for(const id of ['a','b']) $(id).setAttribute('aria-pressed',String(id===next));
  for(const entry of [...stack,state]) if (entry.page==='home' && next==='b') entry.page='maps';
  if (state.page==='maps' && !stack.length && !state.query && next==='a') state=init('home');
  if (next==='a') for(const entry of [...stack,state]) if (entry.page==='inbox') entry.page='pairs';
  render(false,false);
}
$('a').onclick=()=>switchTo('a');
$('b').onclick=()=>switchTo('b');
$('sample').onchange=e=>{fresh=e.target.value==='new';go(landing(),{},true);};
$('reset').onclick=()=>go(landing(),{},true);
$('device').innerHTML=icon('phone')+'Phone';
$('device').onclick=()=>{
  const phone=document.querySelector('.surround').classList.toggle('phone');
  $('device').setAttribute('aria-pressed',String(phone));
  $('device').innerHTML=icon('phone')+(phone?'Full width':'Phone');
};
state=init(landing());
render(false,false);
