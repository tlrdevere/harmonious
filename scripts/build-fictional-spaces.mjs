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
import {clientAssets} from './client-assets.mjs';
import {exerciseHTML,exerciseModule} from './fictional-spaces/render.mjs';

const root=new URL('../',import.meta.url);
const assets=await clientAssets();
await mkdir(new URL('review/',root),{recursive:true});
for(const name of ['oak-street','civic-forum']){
  // Keep each standalone exercise limited to its own fictional roster.
  const script=await exerciseModule(name);
  const html=exerciseHTML(assets,script);
  const file='review/Harmonious-'+name+'.html';
  await writeFile(new URL(file,root),html);
  console.log('Built',file);
}
