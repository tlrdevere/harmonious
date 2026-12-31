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
// Reserved IDs for the two spaces with non-login members in migration 41.
// These are public identifiers. Only the signed-in operator can open them,
// and the database must independently confirm each current membership.
export const testSpaces=[
  {id:'d914230d-e189-47f1-b903-5c85cbaaf46e',name:'Civic Forum'},
  {id:'9fd035bd-b575-4342-ab23-b8d8e60a69be',name:'Oak Street'}
];
export const isTestSpace=id=>testSpaces.some(space=>space.id===id);
