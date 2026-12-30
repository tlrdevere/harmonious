/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
For previously released MIT material, see LICENSES/MIT.txt.
*/
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root=fileURLToPath(new URL('../../',import.meta.url));
const entry='<script type="module" src="./beta-boot.mjs"></script>';

// Only trusted build-time modules can select fixtures. A hosted visit never
// loads the account bootstrap, even when the same browser has a beta session.
export async function exerciseModule(name){
  const start=name?(`
    import * as sample from './scripts/fictional-spaces/${name}.mjs';
    import {openSpace} from './scripts/fictional-spaces/boot.mjs';
    openSpace(sample);`):(`
    import {createPractice,memberships} from './scripts/fictional-spaces/memberships.mjs';
    import {openExercise} from './scripts/fictional-spaces/boot.mjs';
    openExercise(createPractice,memberships);`);
  const result=await build({
    stdin:{resolveDir:root,contents:start+"\nawait import('./dist/app.mjs');"},
    write:false,bundle:true,minify:true,format:'esm',platform:'browser',target:'es2022',
    // Use the account UI with an in-memory store even on disk. Give the UI
    // its own preferences. Only the switcher accesses window.sessionStorage.
    define:{fetch:'globalThis.offlineRequest','location.protocol':'"https:"',
      localStorage:'globalThis.practiceStorage',sessionStorage:'globalThis.practiceStorage'},
    plugins:[{name:'fictional-store',setup(builder){
      builder.onResolve({filter:/^\.\/supabase-store\.mjs$/},()=>({path:'store',namespace:'exercise'}));
      builder.onLoad({filter:/.*/,namespace:'exercise'},()=>({
        contents:"export class SupabaseStore { constructor(){throw Error('Practice has no database.');} }"
      }));
    }}],
    charset:'utf8',legalComments:'inline'
  });
  return result.outputFiles[0].text;
}

export function exerciseHTML(assets,inline){
  const standalone=typeof inline==='string';
  const css=name=>assets['/'+name].body.replace(/@import url\("\.\/([^"]+)"\);/g,(_,nested)=>css(nested));
  let template=assets['/'].body.replace(/<link rel="(manifest|apple-touch-icon|icon)"[^>]*>/g,'');
  if(standalone)template=template.replace(/<link rel="stylesheet" href="\.\/([^"]+)">/g,(_,name)=>'<style>'+css(name)+'</style>');
  const script=standalone?'<script type="module">'+inline.replace(/<\/script/gi,'<\\/script')+'</script>':
    '<script type="module" src="/practice.mjs"></script>';
  const policy=standalone?"script-src 'unsafe-inline'; style-src 'unsafe-inline'":"script-src 'self'; style-src 'self' 'unsafe-inline'";
  template=template.replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; ${policy}; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
  <meta name="robots" content="noindex,nofollow"><link rel="icon" href="data:,">`)
  .replace('</head>',`<style>
    #demo-controls{background:var(--accent-soft);color:var(--ink);font:14px/1.35 var(--sans);padding:9px 16px;border-bottom:1px solid var(--line)}
    #demo-controls [hidden]{display:none!important}
    #demo-controls .practice-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 16px}
    #demo-controls label{margin:0;display:flex;align-items:center;gap:8px}
    #demo-controls small{display:block;color:var(--muted);font-size:12px;margin-top:2px}
    #demo-topics summary,#demo-controls a{color:var(--accent);text-decoration:underline;text-underline-offset:3px;cursor:pointer;padding:8px 0}
    #demo-topics[open]{flex-basis:100%;max-width:750px;line-height:1.5}
    #demo-topics li{margin:5px 0}
    #demo-controls select,#demo-controls button{width:auto;max-width:100%;font:inherit;min-height:38px;padding:5px 9px;border:1px solid var(--line);border-radius:10px}
    #demo-controls select{font-weight:600}
    #demo-controls select:focus-visible,#demo-controls a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
    #demo-controls select:disabled{color:inherit;opacity:.85}
    #demo-controls #demo-return{order:3;flex-basis:100%;text-decoration:underline;color:var(--accent);background:transparent;border:none;white-space:normal;padding:0;min-height:24px}
    #account-signout,#account-access,#change-display-name,#open-workspace,#download-workspace,.account-menu-content>button:not([id]){display:none!important}
    @media(max-width:740px){
      #demo-controls{font-size:13px;padding:8px 12px}
      #demo-controls .practice-row{gap:5px 14px;justify-content:space-between}
      #demo-controls .practice-heading{flex-basis:100%;display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 6px}
      #demo-controls label{flex:1 1 125px;display:grid;gap:2px}
      #demo-controls select{font-size:16px;min-height:44px;min-width:0;width:100%;padding:5px}
      #demo-controls button{font-size:13px;min-height:44px}
      #demo-controls a,#demo-topics summary{display:flex;align-items:center;min-height:44px}
      #demo-topics summary:before{content:'▸';margin-right:5px}
      #demo-topics[open] summary:before{content:'▾'}
    }
    @media(max-width:365px){
      #demo-controls .practice-row{gap:4px 8px}
      #demo-controls #demo-reset{padding:5px 6px}
      #demo-controls .practice-row,#demo-controls #demo-reset{font-size:12px}
    }
  </style></head>`)
  .replace('<header class="topbar">',`<aside id="demo-controls" aria-label="Practice spaces">
    <div class="practice-row">
      <div class="practice-heading"><strong id="demo-title">Practice spaces</strong><small>Fictional people · Reload to reset</small></div>
      <label>Space <select id="demo-space"></select></label>
      <label>View as <select id="demo-person"></select></label>
      <button id="demo-return" type="button" hidden></button>
      <details id="demo-topics" hidden><summary>Discussion questions</summary><ul></ul></details>
      <button id="demo-reset" type="button">Reset demo</button>
      ${standalone?'':'<a href="/" aria-label="Exit practice">Exit</a>'}
    </div>
  </aside><header class="topbar">`);
  if(!template.includes(entry)||!template.includes('id="demo-person"')||!template.includes("connect-src 'none'"))
    throw Error('Update the fictional spaces template.');
  return template.replace(entry,()=>script);
}

export async function practiceAssets(assets){
  return {
    '/practice':{body:exerciseHTML(assets),type:'text/html; charset=utf-8'},
    '/practice.mjs':{body:await exerciseModule(),type:'text/javascript; charset=utf-8'}
  };
}
