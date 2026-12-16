// Simulated account and map data shared across the four design studies.
// The controls only change the presentation. No accounts, messages or maps are written.
(() => {
  const host = document.getElementById('hm-review');
  const apps = [...host.querySelectorAll('.hm-app')];
  const screens = ['discover', 'node', 'conversation', 'worldview'];
  const frames = ['Status Quo', 'Transformative Action', 'Goal State'];
  const nodes = [
    {
      title: 'Red lights make bus trips unpredictable',
      summary: 'On my morning route, the same bus can take twenty minutes one day and thirty the next.',
      reason: 'A single missed light can mean a missed connection at the station.'
    }, {
      title: 'Give buses priority at traffic lights',
      summary: 'If a bus is running late, let the light stay green a few seconds longer.',
      reason: 'One missed light can make a whole busload of people miss their train. A few extra seconds could save everyone a long wait.'
    }, {
      title: 'Riders can count on arriving on time',
      summary: 'People should be able to plan a trip without leaving an extra half hour just in case.',
      reason: 'I want taking the bus to be a practical choice even when you have a shift to start or a child to pick up.'
    }
  ];
  const myIdeas = [
    ['Crossing times vary from block to block', 'At the library, the signal starts flashing before I’m halfway across.'],
    ['Protect the full crossing time at every light', 'Give people enough time to reach the curb, even when a late bus is approaching.'],
    ['Everyone can cross the street safely', 'A child or someone using a walker should have time to cross without rushing.']
  ];
  const marks = {
    discover:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.6 5.4L8 16l2.6-5.4z"/>',
    worldview:'<circle cx="12" cy="5" r="3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/><path d="M12 8v4M5 16v-4h14v4"/>',
    conversation:'<path d="M5 18H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-6 4zM7 9h10M7 13h5"/>',
    next:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
    back:'<path d="M20 12H4m6-6-6 6 6 6"/>',
    open:'<path d="M6 18 18 6M6 6h12v12"/>',
    down:'<path d="m6 9 6 6 6-6"/>',
    plus:'<path d="M4 12h16M12 4v16"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/>',
    people:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 5a3.5 3.5 0 0 1 0 7m2 2q4 2 4 6"/>',
    leaf:'<path d="M5 18C-2 6 14 8 20 3c1 7-1 20-13 16m-4 3 11-11"/>'
  };
  const icon = key => `<svg class="hm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${marks[key]}</svg>`;
  const portrait = person => `<img class="hm-avatar" src="assets/${person}.svg" alt="">`;
  const art = '<img class="hm-art" src="assets/transit.svg" alt="A bus passes a green light on a tree-lined street.">';
  const frame = id => `<span class="hm-frame f${id}">${frames[id]}</span>`;
  const go = (action, content, style = '', extra = '') =>
    `<button type="button" class="cursor-interaction ${style}" data-go="${action}" ${extra}>${content}</button>`;
  const author = `<div class="hm-author">${portrait('mina')}<span><strong>Mina Park</strong><span>Getting around town</span></span></div>`;
  const shared = `<span class="hm-access">${icon('people')} Shared with beta participants</span>`;
  const openDiscussion = go('conversation', icon('conversation') + 'Open conversation', 'hm-primary');
  const state = {screen:'discover', phone:false, node:1, expanded:[1], reply:'', fromThread:false};

  function navigation(style) {
    const place = state.screen === 'node' ? 'discover' : state.screen;
    const nav = [['discover','Discover'],['worldview','My worldview'],['conversation','Conversations']]
      .map(([key, label]) => go(key, icon(key) + label, 'hm-navlink', place === key ? 'aria-current="page"' : '')).join('');
    const logo = '<img class="hm-logo" src="assets/logo.webp" alt="">';
    const wordmark = go('discover', logo + 'Harmonious', 'hm-wordmark');
    const me = go('worldview', portrait('alex') + '<span>Alex Reyes</span>', 'hm-me', 'aria-label="Alex Reyes, my worldview"');
    const menu = `<nav class="hm-menu" aria-label="Main">${nav}</nav>`;
    return `<header class="hm-bar">${wordmark}${style === 'editorial' ? me + menu : menu + me}</header>
      <nav class="hm-mobile" aria-label="Mobile navigation">${nav}</nav>`;
  }

  function related(ids, heading) {
    return `<div class="hm-related"><h2>${heading}</h2><div class="hm-pair">${ids.map(i =>
      go('node-' + i, `<span>${frame(i)}<strong>${nodes[i].title}</strong></span>${icon('open')}`, 'hm-link')
    ).join('')}</div></div>`;
  }

  function discover(style) {
    const read = go('node-1', 'Open node' + icon('next'), 'hm-primary');
    const head = `<h1>${go('node-1', nodes[1].title, 'hm-titlelink')}</h1>`;
    const description = `<p class="hm-lead">${nodes[1].summary}</p>`;
    const topic = '<span class="hm-eyebrow">City life &nbsp; / &nbsp; Transit</span>';
    const pair = related([0,2], 'Connected ideas');
    switch (style) {
      case 'calm':
        return `<article class="hm-feature">
          <div class="hm-kicker">${icon('leaf')} An idea to explore</div>
          ${head}${description}${art}
          <div class="hm-meta">${author}${read}</div>
        </article>${pair}`;
      case 'social':
        return `<div class="hm-heading"><h2>Discover</h2>${topic}</div>
          <article class="hm-feature">
            <div class="hm-meta">${author}${frame(1)}</div>
            ${head}${description}${art}
            <div class="hm-actions">${read}${go('conversation',icon('conversation') + 'Your conversation', 'hm-text')}</div>
          </article>${pair}`;
      case 'editorial':
        return `<div class="hm-heading">${topic}<span class="hm-eyebrow">From the map &nbsp; / &nbsp; 01</span></div>
          <article class="hm-feature">
            <div>${frame(1)}${head}${description}${read}</div>
            <figure>${art}<figcaption>Getting around town <span>by Mina Park</span></figcaption></figure>
          </article>${pair}`;
      case 'blend':
        return `<div class="hm-heading"><h2>Discover</h2>${topic}</div>
          <article class="hm-feature">
            <div class="hm-story">${frame(1)}${head}${description}
              <div class="hm-meta">${author}${read}</div>
            </div>${art}
          </article>${pair}`;
    }
  }

  function node(style) {
    const current = nodes[state.node];
    const others = [0,1,2].filter(i => i !== state.node);
    const talk = state.node === 1 ? `<div class="hm-talk">${openDiscussion}<span class="hm-access">${icon('lock')} Only you and Mina</span></div>` : '';
    const context = `<div class="hm-context">${author}${shared}</div>`;
    const core = `<article class="hm-reading">${frame(state.node)}<h1>${current.title}</h1>
      <p class="hm-lead">${current.summary}</p>
      <div class="hm-reason"><h2>Why this matters to me</h2><p>${current.reason}</p></div>${talk}</article>`;
    const connections = related(others, 'Connected ideas');
    const back = state.fromThread
      ? go('conversation', icon('back') + 'Back to conversation', 'hm-back')
      : go('discover', icon('back') + 'Discover', 'hm-back');
    return `${back}
      ${style === 'editorial' || style === 'blend'
        ? `<div class="hm-columns">${core}<aside>${context}${connections}</aside></div>`
        : context + core + connections}`;
  }

  function conversation(style) {
    const source = go('node-1', `<span>${frame(1)}<strong>${nodes[1].title}</strong></span>${icon('open')}`, 'hm-source');
    const audience = `<span class="hm-access">${icon('lock')} Only you and Mina</span>`;
    const header = `<div class="hm-heading"><h1>Mina Park</h1>${audience}</div>`;
    function turn(person, name, kind, text, link = '') {
      return `<div class="hm-turn ${person}">${portrait(person)}<div>
        <div class="hm-who"><strong>${name}</strong> ${kind}</div><p>${text}</p>${link}
      </div></div>`;
    }
    const discussion = turn('alex','You','Question','Would someone in the crosswalk have less time to get to the other side?') +
      turn('mina','Mina Park','Reply to your question','No. I’d keep the full walk signal and only extend a green light when the crossing is clear. I want reliable trips without making anyone rush.',
        go('node-2', icon('worldview') + ' ' + nodes[2].title + icon('open'), 'hm-cite'));
    const choice = (key, label, symbol) => go(key, icon(symbol) + label, 'hm-text', `aria-pressed="${state.reply === key}"`);
    const preview = state.reply === 'existing'
      ? '<strong>Safe routes · Shared map</strong><p>School crossings need a longer signal.</p>'
      : '<strong>New node on Safe routes</strong><p>Keep the full walk signal, even when the bus is late.</p>';
    const tools = `<div class="hm-reply"><span>Reply with a node</span><div>
        ${choice('existing','Use existing','worldview')}${choice('new','Create new','plus')}</div></div>
      ${state.reply ? `<div class="hm-draft">${preview}${shared}</div>` : ''}`;
    const thread = `<div class="hm-thread">${discussion}${tools}</div>`;
    return style === 'blend' || style === 'editorial'
      ? header + `<div class="hm-columns"><aside><h2>Original node</h2>${source}${author}</aside>${thread}</div>`
      : header + source + thread;
  }

  function worldview(style) {
    const heading = `<div class="hm-heading"><div><span class="hm-eyebrow">My worldview &nbsp; / &nbsp; Outline</span><h1>Streets for everyone</h1></div>
      <span class="hm-access">${icon('lock')} Private · Only you</span></div>`;
    const rows = myIdeas.map(([title, description], i) => {
      const open = state.expanded.includes(i);
      return `<div class="hm-entry f${i}">${go('toggle-' + i, frame(i) + `<strong>${title}</strong>` + icon('down'), 'hm-row', `aria-expanded="${open}"`)}
        ${open ? `<p>${description}</p>` : ''}</div>`;
    });
    if (style === 'editorial') return heading + `<div class="hm-index">${rows.map((row,i) =>
      `<div class="hm-indexrow"><span>0${i+1}</span>${row}</div>`).join('')}</div>`;
    return heading + `<div class="hm-outline">${rows.join('')}</div>`;
  }

  const views = {discover, node, conversation, worldview};
  function render() {
    host.classList.toggle('hm-phone', state.phone);
    for (const button of host.querySelectorAll('[data-screen]')) {
      button.setAttribute('aria-pressed', button.dataset.screen === state.screen);
    }
    for (const button of host.querySelectorAll('[data-layout]')) {
      button.setAttribute('aria-pressed', (button.dataset.layout === 'phone') === state.phone);
    }
    for (const app of apps) {
      const style = ['calm','social','editorial','blend'].find(key => app.classList.contains(key));
      app.innerHTML = `<div class="hm-shell">${navigation(style)}
        <div class="hm-content view-${state.screen}">${views[state.screen](style)}</div></div>`;
    }
    host.dispatchEvent(new Event('hm-render'));
  }

  function restore(saved) {
    const input = saved?.privateContent;
    if (!input || !screens.includes(input.screen)) return;
    state.screen = input.screen;
    state.phone = input.phone === true;
    state.fromThread = state.screen === 'node' && input.fromThread === true;
    state.node = [0,1,2].includes(input.node) ? input.node : 1;
    state.reply = ['new','existing'].includes(input.reply) ? input.reply : '';
    state.expanded = [0,1,2].filter(i => Array.isArray(input.expanded) && input.expanded.includes(i));
  }
  host.addEventListener('click', event => {
    const button = event.target.closest('[data-go],[data-screen],[data-layout]');
    if (!button) return;
    const {go:action, screen, layout} = button.dataset;
    if (layout) state.phone = layout === 'phone';
    else if (screen || screens.includes(action)) {
      state.screen = screen || action;
      state.fromThread = false;
      if (state.screen === 'node') state.node = 1;
    } else if (action.startsWith('node-')) {
      state.fromThread = state.screen === 'conversation' || state.fromThread;
      state.node = Number(action.at(-1));
      state.screen = 'node';
    } else if (action.startsWith('toggle-')) {
      const id = Number(action.at(-1));
      state.expanded = state.expanded.includes(id) ? state.expanded.filter(i => i !== id) : [...state.expanded,id];
    } else if (action === 'new' || action === 'existing') {
      state.reply = state.reply === action ? '' : action;
    }
    const app = button.closest('.hm-app');
    const previousScreen = app?.querySelector('.hm-content').className;
    render();
    if (app) {
      const page = app.querySelector('.hm-content');
      if (page.className === previousScreen && !action.startsWith('node-')) {
        const same = [...app.querySelectorAll('[data-go]')].find(el => el.dataset.go === action && el.getClientRects().length);
        same?.focus({preventScroll:true});
      } else {
        const target = button.matches('.hm-back[data-go="conversation"]') ? page.querySelector('.hm-cite') : page.querySelector('button');
        target?.focus({preventScroll:true});
        if (app.getBoundingClientRect().top < 0) app.scrollIntoView({block:'start'});
      }
    }
    window.openai?.setWidgetState?.({modelContent:null, privateContent:{...state}})?.catch(() => {});
  });
  restore(window.openai?.widgetState);
  window.addEventListener('openai:set_globals', event => {
    const saved = event.detail?.globals?.widgetState;
    if (saved) { restore(saved); render(); }
  });
  render();
})();
