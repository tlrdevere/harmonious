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
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {openPortable} from './open-portable.mjs';
import {seedWorld} from '../scripts/fictional-spaces/seed.mjs';
import * as oak from '../scripts/fictional-spaces/oak-street.mjs';
import * as civic from '../scripts/fictional-spaces/civic-forum.mjs';
import {projectAccountWorkspace} from '../worker/account-policy.mjs';
import {questionnaireAnswers,scoreQuestionnaire} from '../dist/questionnaire-model.mjs';
import '../scripts/build-fictional-spaces.mjs';

const {chromium}=await import(process.env.HARMONIOUS_PLAYWRIGHT?pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT):'playwright');
const browser=await chromium.launch({channel:process.env.HARMONIOUS_BROWSER||'chromium'});
try{
  for(const [name,sample,unrelated,width] of [['oak-street',oak,civic,1280],['civic-forum',civic,oak,390]]){
    const {members,prompts}=sample;
    const {snapshot,actors}=seedWorld(members,prompts);
    const path='Harmonious-'+name+'.html';
    const html=await readFile(new URL('../review/'+path,import.meta.url),'utf8');
    assert.equal(actors.length,24);
    for(const p of unrelated.members)assert(!html.includes(p.name),'A different roster was bundled.');
    const scores=new Set();
    for(const [i,actor] of actors.entries()){
      const {workspace}=projectAccountWorkspace(snapshot,actor.id);
      assert.equal(workspace.maps.length,24);
      const map=workspace.maps.find(m=>m.ownerId===actor.id);
      const answers=questionnaireAnswers(map);
      const score=scoreQuestionnaire(answers,map.questionnaire.version);
      assert(score.plottable);
      scores.add([score.x,score.y].join(','));
      for(const {item} of sample.topics||[]){
        assert.equal(answers[item].rating,members[i].ratings[item]);
        if(item!==16)assert(answers[item].note.trim());
      }
      for(const {from,to,ask,reply} of prompts){
        const included=from===i||to===i;
        assert.equal(workspace.discussions.some(d=>d.body===ask),included);
        if(reply)assert.equal(workspace.discussions.some(d=>d.body===reply),included);
      }
    }
    assert.equal(scores.size,24);
    const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce',hasTouch:width<600});
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(!r.isNavigationRequest())errors.push('Unexpected network request');});
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,120));});
    await openPortable(page,path);
    const ready=async i=>{
      await page.locator('#account-display').filter({hasText:members[i].name}).waitFor();
      assert.equal(await page.locator('#demo-person').inputValue(),String(i));
      assert.equal(await page.locator('#demo-person option').count(),24);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    };
    await ready(0);
    if(sample.topics){
      await page.locator('#demo-topics summary').click();
      for(const {question} of sample.topics)await page.locator('#demo-topics li').filter({hasText:question}).waitFor();
      await page.locator('#demo-topics summary').click();
    }
    await page.locator('#library-people').click();
    await page.locator('#people-feed[open] article').first().waitFor();
    assert.equal(await page.locator('#people-feed article').count(),3);
    await page.keyboard.press('Escape');
    await page.locator('#activity-open').click();
    const group=page.locator('#activity-list details').filter({hasText:members[1].name}).first();
    await group.locator('summary').click();
    await group.getByRole('button',{name:'Mark read',exact:true}).first().click();
    await group.getByRole('button',{name:'Mark unread',exact:true}).first().waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#demo-person').selectOption('1');
    await ready(1);
    await page.locator('#demo-person').selectOption('0');
    await ready(0);
    await page.locator('#activity-open').click();
    await group.locator('summary').click();
    await group.getByRole('button',{name:'Mark unread',exact:true}).first().waitFor();
    await group.getByRole('button',{name:'Open activity',exact:true}).first().click();
    const panel=page.locator('.discussion-popover');
    await panel.getByRole('button',{name:'Respond',exact:true}).click();
    await panel.locator('input[value="answer"]').check();
    const reply='I would like to compare the evidence for both options.';
    await panel.locator('#interaction-comment').fill(reply);
    await panel.getByRole('button',{name:'Send response',exact:true}).click();
    await panel.getByRole('button',{name:'Edit',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#storage-status[data-state=saved]').waitFor({state:'attached'});
    await page.locator('#demo-person').selectOption('1');
    await ready(1);
    await page.locator('#activity-open').click();
    await page.locator('#activity-list article').filter({hasText:reply}).first().waitFor({state:'attached'});
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Explore maps',exact:true}).click();
    await page.locator('#discovery-compass').click();
    await page.locator('.compass-grid .compass-point').first().waitFor();
    assert.equal(await page.locator('.compass-discovery .compass-point').count(),24);
    page.once('dialog',d=>d.accept());
    await Promise.all([page.waitForEvent('load'),page.locator('#demo-reset').click()]);
    await ready(0);
    await page.locator('#activity-open').click();
    await group.locator('summary').click();
    await group.getByRole('button',{name:'Mark read',exact:true}).first().waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();}
console.log('Both isolated fictional spaces passed map, dialogue, Activity, participant switching, feed, Compass and reset checks.');
