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
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {clientAssets} from './client-assets.mjs';

const root=new URL('../',import.meta.url);
const assets=await clientAssets();
const css=name=>assets['/'+name].body.replace(/@import url\("\.\/([^"]+)"\);/g,(_,nested)=>css(nested));
const template=assets['/'].body
  .replace(/<link rel="stylesheet" href="\.\/([^"]+)">/g,(_,name)=>'<style>'+css(name)+'</style>')
  .replace(/<link rel="(manifest|apple-touch-icon|icon)"[^>]*>/g,'')
  .replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
  <meta name="robots" content="noindex,nofollow"><link rel="icon" href="data:,">`)
  .replace('</head>',`<style>
    #demo-controls{font:14px var(--sans);background:var(--accent-soft);color:var(--ink);display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 16px;padding:8px 12px}
    #demo-controls label{display:flex;align-items:center;gap:8px}
    #demo-topics summary{cursor:pointer;text-decoration:underline;text-underline-offset:3px}
    #demo-topics[open]{flex-basis:100%;max-width:750px;line-height:1.5}
    #demo-topics li{margin:5px 0}
    #demo-controls select,#demo-controls button{width:auto;max-width:100%;font:inherit;min-height:36px;padding:5px 9px;border:1px solid var(--line);border-radius:10px}
    #account-signout,#account-access,.account-menu-content>button:not([id]){display:none!important}
    @media(max-width:550px){#demo-controls{font-size:13px;gap:5px 9px}#demo-controls label{order:3;width:100%;justify-content:center}#demo-controls select{font-size:16px}}
  </style></head>`)
  .replace('<header class="topbar">',`<aside id="demo-controls" aria-label="Fictional test space">
    <strong id="demo-space"></strong><label>View as <select id="demo-person"></select></label>
    <button id="demo-reset" type="button">Reset demo</button><small>Only fictional people here · Reload to reset</small>
    <details id="demo-topics" hidden><summary>Discussion questions</summary><ul></ul></details>
  </aside><header class="topbar">`);

await mkdir(new URL('review/',root),{recursive:true});
for(const name of ['oak-street','civic-forum']){
  // Each bundle imports only its own roster. This entry is never included
  // by the release asset list, the public sample site or the Worker build.
  const result=await build({
    stdin:{resolveDir:fileURLToPath(root),contents:`
      import * as sample from './scripts/fictional-spaces/${name}.mjs';
      import {openSpace} from './scripts/fictional-spaces/boot.mjs';
      openSpace(sample);
      import('./dist/app.mjs');`},
    write:false,bundle:true,format:'esm',platform:'browser',target:'es2022',
    // Use the account UI even on disk. File mode would promise a draft
    // download, whereas these exercises save to the in-memory store.
    define:{fetch:'globalThis.offlineRequest','location.protocol':'"https:"'},charset:'utf8',legalComments:'inline'
  });
  const slot='<script type="module" src="./beta-boot.mjs"></script>';
  if(!template.includes(slot)||!template.includes('id="demo-person"'))throw Error('Update the offline demo template.');
  const html=template.replace(slot,()=>'<script type="module">'+result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
  const file='review/Harmonious-'+name+'.html';
  await writeFile(new URL(file,root),html);
  console.log('Built',file);
}
