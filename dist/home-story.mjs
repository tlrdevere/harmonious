// All artwork and dialogue are fictional. This example never reads a workspace.
const street=`
  <circle cx="334" cy="49" r="25" fill="#ffcd75"/>
  <path d="M0 160V63h50v50h8V38h50v88h22V87h154V70h29v45h44V92h43v68Z" fill="#c4dfd5"/>
  <path d="M14 83h23M14 98h23M70 55h23M70 71h23M70 87h23M366 107h23" stroke="#fffefa" stroke-width="7" stroke-dasharray="8 7"/>
  <path d="M0 146Q33 111 71 135Q97 98 127 142H287Q312 122 333 142Q372 92 400 125V160H0Z" fill="#8fc2af"/>
  <path d="M0 160h400v44H0Z" fill="#fff2d9"/>
  <path d="M0 160h400" stroke="#719c88" stroke-width="2"/>
  <g transform="translate(0 160)">
    <g class="story-bus">
      <path d="M118 -7v-51q0 -9 9 -9h126q13 0 18 12l9 26v22Z" fill="#0c594b"/>
      <path d="M128 -57h17v21h-17zm23 0h17v21h-17zm23 0h17v21h-17zm23 0h17v21h-17zm23 0h17v21h-17zm25 0h17l8 21h-25Z" fill="#d4eee6"/>
      <path d="M118 -25h162" stroke="#ffc966" stroke-width="6"/>
      <rect x="228" y="-49" width="14" height="42" rx="1" fill="#102f2b"/>
      <path d="M122 -15h5m144 0h6" stroke="#fffefa" stroke-width="5"/>
      <g fill="#fffefa" stroke="#102f2b" stroke-width="7">
        <circle cx="148" cy="-9" r="8"/><circle cx="254" cy="-9" r="8"/>
      </g>
    </g>
  </g>`;
const compass=`
  <circle cx="200" cy="102" r="86" fill="#fffefa" stroke="#96b7aa"/>
  <path d="M114 102h172M200 16v172" stroke="#719c88" stroke-width="2"/>
  <path d="M157 28v148M243 28v148M126 59h148M126 145h148" stroke="#96b7aa" stroke-dasharray="4 5"/>
  <g class="story-enter">
    <circle cx="159" cy="128" r="10" fill="#0c594b" stroke="#fffefa" stroke-width="3"/>
    <path d="M149 128h-43" stroke="#0c594b" stroke-width="2"/>
    <text x="81" y="135">Alex</text>
  </g>`;
const steps=[
  {
    title:'Answer a question',
    copy:'Alex agrees that local taxes should pay for free city buses. It’s one of the statements on the worldview questionnaire.',
    art:`${street}
      <g class="story-enter">
        <rect x="99" y="16" width="202" height="60" rx="14" fill="#fffefa"/>
        <text x="200" y="42">Free bus fares?</text>
        <g class="story-second" fill="#0c594b">
          <path d="m151 59 5 5 9 -10" fill="none" stroke="#0c594b" stroke-width="3"/>
          <text x="211" y="65" font-size="17">4 · Agree</text>
        </g>
      </g>`
  },
  {
    title:'See where you stand',
    copy:'Each answer becomes an idea on Alex’s map. With enough ratings, Alex can also see an estimate on the political compass.',
    art:`<g class="story-enter">
        <path d="M90 38v128" stroke="#456d5d" stroke-width="3"/>
        <rect x="18" y="18" width="144" height="40" rx="12" fill="#edaaa7"/>
        <text x="90" y="45" fill="#492323">Costly rides</text>
        <rect x="18" y="82" width="144" height="40" rx="12" fill="#a4c7eb"/>
        <text x="90" y="109" fill="#204c74">Free buses</text>
        <rect x="18" y="146" width="144" height="40" rx="12" fill="#a9cfa8"/>
        <text x="90" y="173" fill="#1a4018">Access for all</text>
      </g>
      <g class="story-second">
        <circle cx="290" cy="102" r="86" fill="#fffefa" stroke="#96b7aa"/>
        <path d="M204 102h172M290 16v172" stroke="#719c88" stroke-width="2"/>
        <circle cx="249" cy="128" r="10" fill="#0c594b"/>
        <text x="326" y="141">Alex</text>
        <path d="M259 128h39" stroke="#0c594b" stroke-width="2"/>
      </g>`
  },
  {
    title:'Find someone to think with',
    copy:'After signing in, Alex finds Maya’s shared map. She wants affordable travel too, but favors discounts for riders on low incomes.',
    art:`${compass}
      <g class="story-second">
        <path d="M169 122 235 80" stroke="#57756b" stroke-dasharray="5 5" stroke-width="2"/>
        <circle cx="243" cy="75" r="10" fill="#9b4235" stroke="#fffefa" stroke-width="3"/>
        <path d="M253 75h43" stroke="#9b4235" stroke-width="2"/>
        <text x="330" y="82" fill="#883828">Maya</text>
      </g>`
  },
  {
    title:'Ask about one idea',
    copy:'Alex asks who might miss out on a discount. Maya explains that some riders might never hear about it or apply.',
    art:`<g class="story-enter">
        <circle cx="45" cy="65" r="20" fill="#0c594b"/><text x="45" y="72" fill="#fffefa">A</text>
        <path d="M76 84V35q0 -16 16 -16h219q16 0 16 16v33q0 16 -16 16H95l-19 9Z" fill="#fffefa"/>
        <text x="201" y="47">Who could miss out<tspan x="201" dy="22">on a discount?</tspan></text>
      </g>
      <g class="story-second">
        <circle cx="355" cy="155" r="20" fill="#9b4235"/><text x="355" y="162" fill="#fffefa">M</text>
        <path d="M324 173v-49q0 -16 -16 -16H89q-16 0 -16 16v33q0 16 16 16h216l19 9Z" fill="#ffdfcd"/>
        <text x="198" y="136">Anyone who doesn’t<tspan x="198" dy="22">know to apply.</tspan></text>
      </g>`
  },
  {
    title:'Agree on a first step',
    copy:'Alex and Maya still differ on free fares for everyone. Both would try giving eligible riders the discount automatically.',
    art:`${street}
      <g class="story-enter">
        <path d="M54 62Q132 62 200 44Q268 62 346 62" stroke="#456d5d" stroke-width="3" fill="none"/>
        <circle cx="54" cy="62" r="20" fill="#0c594b"/><text x="54" y="69" fill="#fffefa">A</text>
        <circle cx="346" cy="62" r="20" fill="#9b4235"/><text x="346" y="69" fill="#fffefa">M</text>
      </g>
      <g class="story-second">
        <rect x="103" y="15" width="194" height="60" rx="14" fill="#fffefa"/>
        <text x="200" y="41" fill="#0c594b">Automatic<tspan x="200" dy="22">discounts</tspan></text>
      </g>`
  }
];

export function openHomeStory(){
  if(document.querySelector('#home-story[open]'))return;
  const dialog=document.createElement('dialog');
  dialog.id='home-story';
  dialog.setAttribute('aria-labelledby','story-title');
  dialog.innerHTML=`
    <header>
      <h2 id="story-title">A fictional example</h2>
      <button type="button" aria-label="Close example" autofocus>×</button>
    </header>
    <div class="story-steps" aria-hidden="true">${steps.map(()=>'<span></span>').join('')}</div>
    <div class="story-scenes" aria-live="polite" aria-atomic="true">
      ${steps.map(({title,copy,art},index)=>`
        <section>
          <svg aria-hidden="true" viewBox="0 0 400 204" text-anchor="middle" fill="currentColor" stroke-linecap="round" stroke-linejoin="round">${art}</svg>
          <h3><span class="visually-hidden">Step ${index+1} of ${steps.length}. </span>${title}</h3>
          <p>${copy}</p>
        </section>`).join('')}
    </div>
    <footer>
      <button type="button" class="story-play"></button>
      <button type="button" class="story-prev">Previous</button>
      <button type="button" class="story-next primary">Next</button>
    </footer>`;
  const [close,play,prev,next]=dialog.querySelectorAll('button');
  const scenes=dialog.querySelectorAll('section'),progress=dialog.querySelectorAll('.story-steps span');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let timer,step=0;
  function show(index,playing=false){
    clearTimeout(timer);
    step=index;
    const finished=step===steps.length-1;
    scenes.forEach((scene,i)=>{
      scene.setAttribute('aria-hidden',String(i!==step));
      progress[i].classList.toggle('story-lit',i<=step);
    });
    dialog.classList.toggle('story-playing',playing);
    prev.setAttribute('aria-disabled',String(step===0));
    play.textContent=finished?'Replay':playing?'Pause':'Play';
    next.textContent=finished?'Done':'Next';
    if(playing&&!finished)timer=setTimeout(()=>show(step+1,true),7000);
  }
  close.onclick=()=>dialog.close();
  prev.onclick=()=>{if(step>0)show(step-1);};
  next.onclick=()=>step===steps.length-1?dialog.close():show(step+1);
  play.onclick=()=>step===steps.length-1?show(0,true):show(step,!dialog.classList.contains('story-playing'));
  const pause=()=>show(step);
  const hidden=()=>{if(document.hidden)pause();};
  document.addEventListener('visibilitychange',hidden);
  reduced.addEventListener('change',pause);
  dialog.onclose=()=>{
    clearTimeout(timer);
    document.removeEventListener('visibilitychange',hidden);
    reduced.removeEventListener('change',pause);
    dialog.remove();
  };
  // The account gate hides its siblings while signed out. Native stacked
  // dialogs restore focus to the opener in the underlying chooser on Escape.
  (document.querySelector('.account-locked #account-gate')||document.body).append(dialog);
  show(0,!reduced.matches);
  dialog.showModal();
}
