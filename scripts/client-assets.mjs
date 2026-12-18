import {readFile} from 'node:fs/promises';
import {checkReleases} from './review-questionnaire.mjs';

// The explicit allowlist keeps configuration and server files out of releases.
export const clientFiles=[
  'guest-workspace.mjs','guest-workspace.css','guest-transfer.mjs','guest-export.mjs','guest-export.css',
  'home-story.mjs','home-story.css','people-to-think-with.mjs','people-to-think-with.css',
  'index.html','questionnaire-releases.mjs','questionnaire-catalog.mjs','questionnaire-model.mjs','compass-ui.mjs','questionnaire-ui.mjs','questionnaire.css','compass.css','outline.css','comparison-outline.css','outline-projection.mjs','presentation-route.mjs','map-outline-ui.mjs','comparison-outline-ui.mjs','presentation-ui.mjs','fonts.css','style.css','library.css','reasoning.css','accounts.css','activity.css','dialogue-navigation.css','outline-dialogue.css','map-history.css','inquiry-review.css','map-history.mjs','map-history-ui.mjs','profile-view.css','consensus.css','consensus-model.mjs','consensus-sources.mjs','consensus-results.mjs','consensus-ui.mjs','design.css','home.css','activity-ui.mjs','topic-layout.mjs','topic-focus-ui.mjs','layout.mjs','confidence.mjs','confidence-ui.mjs','frame-palette.mjs','data.mjs','model.mjs','account-model.mjs','facilitation.mjs','facilitator-ui.mjs','facilitation-presentation.mjs','test-accounts-ui.mjs','home-ui.mjs','sharing-review-ui.mjs','account-access-ui.mjs','moderation-ui.mjs','member-safety-ui.mjs','communities-ui.mjs','workspace-spaces.mjs','community-sharing-ui.mjs','community-sharing.css','community-questionnaire.css','workspace-spaces.css','account-ui.mjs','account-challenge.mjs','adoption.mjs','adoption-fulfillment.mjs','adoption-ui.mjs','workspace.mjs','definitions.mjs','definitions-ui.mjs','counterparts.mjs','counterpart-ui.mjs','conversation-tree.mjs','premise.mjs','premise-ui.mjs','reflection.mjs','reflection-ui.mjs','discussion.mjs','standstill.mjs','standstill-ui.mjs','interaction-grammar.mjs','interaction-presentation.mjs','interaction-search-ui.mjs','conversation-overview-ui.mjs','interaction-application.mjs','interaction-application-ui.mjs','interaction-nodes-ui.mjs','inquiry-review.mjs','interaction-ui.mjs','discussion-ui.mjs','reasoning-view.mjs','reasoning-layout.mjs','reasoning-ui.mjs','argument-dialogue.mjs','argument-dialogue-ui.mjs','argument.mjs','argument-canvas.mjs','argument-ui.mjs','comparison-layout.mjs','comparison-routing.mjs','source-connections-ui.mjs','compare-canvas.mjs','participation-ui.mjs','library-summary.mjs','library-ui.mjs','node-actions.mjs','node-face-editor.mjs','map-connections-ui.mjs','workspace-ui.mjs','app.mjs','beta-boot.mjs'];

export async function clientAssets({accounts=true}={}){
  await checkReleases();
  const assets={};
  // Public pages belong to the hosted site. The downloadable map opens directly in the workspace.
  const publicFile=name=>readFile(new URL('../dist/'+name,import.meta.url),'utf8');
  const footer=accounts?await publicFile('public-footer.html'):'';
  for(const file of clientFiles){
    let body=await readFile(new URL('../dist/'+file,import.meta.url),'utf8');
    if(accounts&&file==='index.html'){
      const styles=['accounts.css','activity.css','design.css','home.css','guest-workspace.css','guest-export.css','people-to-think-with.css','home-story.css'];
      // Hide workspace controls even before the module graph finishes loading.
      const gate='<main id="account-gate" class="account-gate"><p class="home-status" role="status">Opening Harmonious…</p><noscript>Turn on JavaScript to use Harmonious.</noscript>'+footer+'</main>';
      body=body.replace('<link rel="stylesheet" href="./design.css">',
        styles.map(name=>`<link rel="stylesheet" href="./${name}">`).join(''))
        .replace('</head>', '<link rel="icon" type="image/png" href="/harmonious-180.png">'+
          '<link rel="manifest" href="/harmonious.webmanifest">'+
          '<link rel="apple-touch-icon" sizes="180x180" href="/harmonious-180.png">'+
          '<meta name="apple-mobile-web-app-title" content="Harmonious">'+
          '<meta name="theme-color" content="#0c594b"></head>')
        .replace('<body>','<body class="accounts account-locked">'+gate)
        .replace('src="./app.mjs"','src="./beta-boot.mjs"');
    }
    assets['/'+file]={body,type:file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'};
  }
  // Only the online account application has a stable launch origin.
  // Keep the portable files and the older Sites demo independent of it.
  if(accounts){
    const about=(await publicFile('about.html')).replace('<!-- public footer -->',footer);
    assets['/about']={body:about,type:'text/html; charset=utf-8'};
    assets['/harmonious.webmanifest']={
      body:await readFile(new URL('../dist/harmonious.webmanifest',import.meta.url),'utf8'),
      type:'application/manifest+json; charset=utf-8'
    };
    for(const size of [180,192,512]){
      const path=`/harmonious-${size}.png`;
      assets[path]={body:await readFile(new URL('../dist'+path,import.meta.url)),type:'image/png'};
    }
  }
  assets['/']=assets['/index.html'];
  return assets;
}
