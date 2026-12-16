// A design study. All views are local, with no credentials, account reads or writes.
(() => {
  const root = document.getElementById('harmonious-home');
  const stage = root.querySelector('.hh-stage');
  const frames = [
    {
      key:'now', label:'Status Quo', question:'What’s happening now?',
      description:'Describe something you notice about the world. Add what led you to see it that way.'
    },
    {
      key:'change', label:'Transformative Action', question:'What could we change?',
      description:'Suggest a change, then link it to the part of the world you want to improve.'
    },
    {
      key:'future', label:'Goal State', question:'What do you hope for?',
      description:'Describe the future you hope for. What would tell you that the change worked?'
    }
  ];
  const icons = {
    arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/>',
    compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.7 5.3L8 16l2.7-5.3Z"/>',
    expand:'<path d="M5 12h14M12 5v14"/>',
    less:'<path d="M5 12h14"/>'
  };
  const svg = name => `<svg width="20" height="20" class="hh-icon" viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
  const button = (action, text, style='', attrs='') =>
    `<button type="button" class="cursor-interaction ${style}" data-action="${action}" ${attrs}>${text}</button>`;
  const privateLabel = text => `<div class="hh-private">${svg('lock')}${text}</div>`;
  const previews = {
    how: {
      title:'How it works',
      rows:[
        ['Make a map', 'Start with a questionnaire or write in your own words. Each idea has a place on your map, with space to explain why you hold that view.'],
        ['Compare perspectives', 'Read a shared map alongside yours. Two people might want the same outcome and have different ideas about how to get there.'],
        ['Ask about an idea', 'Choose a specific idea on their map to start a conversation. The two of you can point to an existing idea or add a new one when you reply.']
      ]
    },
    guide: {
      title:'Choose a questionnaire',
      rows:[
        ['Worldview questionnaire · U.S. pilot','12 core statements, with 18 more if you want to go further.'],
        ['While you answer','Rate each statement and add a reason if you like. Skip any question or save a private draft and come back later.'],
        ['When you finish','Your answers become ideas on a private map. You can edit them, add connections and decide whether to share your map.']
      ]
    },
    blank: {
      title:'Start with a blank map',
      rows:[
        ['Begin anywhere','Pick one of the three questions below. Write one idea in your own words.'],
        ['Follow your reasoning','Add the reason behind your idea or connect it to something else on your map. You can change your mind and edit it later.']
      ]
    },
    explore: {
      title:'Explore shared maps',
      rows:[
        ['Browse first','Once signed in, you can read maps people have shared with you. You can explore without completing a questionnaire or creating your own map.'],
        ['Follow an idea','Open an idea to see what led someone to it. Ask the author about that idea in a conversation only the two of you can read.']
      ]
    },
    mine: {
      title:'My worldview',
      rows:[
        ['Private · Only you','Revisit a question below to see how the parts of your map fit together. You decide whether to share your map.'],
        ['Add to your map','Keep writing in your own words, or use a questionnaire to think about ideas you haven’t considered yet.']
      ]
    }
  };
  let state = {member:false, phone:false, panel:'', frame:-1};
  let previous = '';
  const preferences = {title:100, artwork:true, privacy:true};
  const action = (where,text) => button(where,text + svg('arrow'),'hh-primary');
  const explore = button('explore',svg('compass')+'Explore maps','hh-explore');

  function hero() {
    const title = state.member ? 'Welcome back,<br><em>Alex.</em>' : 'How do you<br>see <em>the world?</em>';
    const text = state.member
      ? 'Revisit what you believe, add a new idea, or see how someone else’s map compares with yours.'
      : 'Map what you believe and why. Explore other worldviews and ask people about the ideas on their maps.';
    const choices = state.member
      ? action('mine','Open my map') + button('guide','Questionnaires','hh-secondary')
      : action('guide','Choose a questionnaire') + button('blank','Start from scratch','hh-secondary');
    return `<div class="hh-intro">
      <h1>${title}</h1>
      <p>${text}</p>
      <div class="hh-choices">${choices}</div>
      ${privateLabel(state.member ? 'Your map is private.' : 'Your map stays private until you share it.')}
    </div>`;
  }

  function detail() {
    const view = previews[state.panel];
    return `<section class="hh-details">
      <div class="hh-detail-title"><h1>${view.title}</h1>
        ${button('close',svg('close'),'hh-close','aria-label="Back to homepage"')}</div>
      ${view.rows.map(([heading,paragraph]) => `<div class="hh-explain"><h3>${heading}</h3><p>${paragraph}</p></div>`).join('')}
      ${state.panel === 'blank' ? privateLabel('Only you can see your map until you share it.') : ''}
      ${state.panel === 'guide' ? button('blank','Start from scratch instead' + svg('arrow'),'hh-secondary') : ''}
    </section>`;
  }

  function questions() {
    const links = frames.map(({key,label,question},i) => {
      const active = state.frame === i;
      return button(key, `<img src="assets/${key}.svg" alt="" width="114" height="84">
        <span class="hh-prompt"><span class="hh-frame">${label}</span>
          <span class="hh-question">${question}</span></span>
        ${svg(active ? 'less':'expand')}`, 'hh-part hh-' + key, `aria-expanded="${active}"`);
    });
    return `<section class="hh-questions" aria-label="Explore a worldview map">
      <h2>${state.member ? 'The parts of your map' : 'Three questions to start your map'}</h2>
      <div class="hh-parts">${links.join('')}</div>
      ${state.frame >= 0 ? `<p class="hh-answer"><strong>${frames[state.frame].label}</strong> ${frames[state.frame].description}</p>` : ''}
    </section>`;
  }

  function render(focus) {
    stage.classList.toggle('hh-phone',state.phone);
    for (const control of root.querySelectorAll('[data-size]')) control.setAttribute('aria-pressed', (control.dataset.size === 'phone') === state.phone);
    for (const control of root.querySelectorAll('[data-visit]')) control.setAttribute('aria-pressed', (control.dataset.visit === 'return') === state.member);
    stage.innerHTML = `<header class="hh-header">
      ${button('home','<img class="hh-logo" src="assets/logo.webp" alt="">Harmonious','hh-brand','aria-label="Harmonious home"')}
      <nav aria-label="Main">${button('how','How it works','hh-how')}${explore}
        ${button('visit', state.member ? 'Sign out' : 'Sign in','hh-sign')}
      </nav>
    </header>
    <div class="hh-main">
      ${state.panel ? detail() : hero()}
      <img class="hh-art" src="assets/perspectives.svg" alt="Two profiles share a landscape connected by a trail of ideas." width="540" height="445">
    </div>
    ${questions()}`;
    if (focus) {
      const target = stage.querySelector('[data-action="'+focus+'"]');
      (target || stage.querySelector('.hh-brand')).focus({preventScroll:true});
      if (focus === 'close' && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({block:'start'});
      if (state.frame >= 0) stage.querySelector('.hh-answer').scrollIntoView({block:'nearest'});
    }
    const announcement = stage.querySelector('.hh-answer') || stage.querySelector('h1');
    root.querySelector('.hh-live').textContent = announcement.innerText;
  }

  function restore(snapshot) {
    const stored = snapshot?.privateContent;
    if (stored) {
      state = {
        phone:stored.phone === true, member:stored.member === true,
        frame:[0,1,2].includes(stored.frame) ? stored.frame : -1,
        panel:typeof stored.panel === 'string' && Object.hasOwn(previews,stored.panel) ? stored.panel : ''
      };
    }
    render();
  }
  root.addEventListener('click', event => {
    const control = event.target.closest('button');
    if (!control) return;
    const {action:key,visit,size} = control.dataset;
    let focus = key;
    if (size) state.phone = size === 'phone';
    else if (visit || key === 'visit') {
      state.member = visit ? visit === 'return' : !state.member;
      state.panel = '';
      state.frame = -1;
    } else if (key === 'home' || key === 'close') {
      state.panel = '';
      state.frame = -1;
      focus = key === 'close' ? previous || 'home' : 'home';
    } else if (Object.hasOwn(previews,key)) {
      previous = key;
      state.panel = key;
      state.frame = -1;
      focus = 'close';
    } else {
      const index = frames.findIndex(f => f.key === key);
      if (index < 0) return;
      state.frame = state.frame === index ? -1 : index;
    }
    render(focus);
    window.openai?.setWidgetState?.({modelContent:null,privateContent:{...state}})?.catch(() => {});
  });

  restore(window.openai?.widgetState);
  window.addEventListener('openai:set_globals', event => {
    if (event.detail?.globals?.widgetState) restore(event.detail.globals.widgetState);
  });
  if (globalThis.Tweak) {
    const controls = new Tweak({container:stage,onChange() {
      stage.style.setProperty('--hh-scale',preferences.title / 100);
      stage.classList.toggle('hh-noart',!preferences.artwork);
      stage.classList.toggle('hh-nonote',!preferences.privacy);
    }});
    controls.addSlider(preferences,'title',{label:'Headline size',min:90,max:110,step:5,unit:'%'});
    controls.addToggle(preferences,'artwork',{label:'Illustration'});
    controls.addToggle(preferences,'privacy',{label:'Privacy reminder'});
  }
})();
