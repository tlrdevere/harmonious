import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {inspectBeta} from '../scripts/check-cloudflare-beta.mjs';

const version = 'eee8597c-ca5a-4d8b-85c0-ebd89723abb2';
const deployment = 'eac85c21-72e8-4a97-84be-d7f2acf79dbc';
const account = 'a'.repeat(32), tag = 'b'.repeat(32), owner = randomUUID();
const token = 'fixture-credential', privateText = 'never include this in output';
const module = Buffer.from('export default {}\r\n');
const digest = createHash('sha256').update(module).digest('hex');

async function probe(options = {}) {
  const bindings = ['SIGNUP_MODE','SUPABASE_CAPTCHA_ENABLED','SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SECRET_KEY','SUPABASE_URL','TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY']
    .map(name => ({name, type: 'secret_text'}));
  bindings.push({name:'APP_ORIGIN', type:'plain_text', text:'https://projectharmonious.app'},
    {name:'TEST_ACCOUNT_ADMIN_ID', type:'plain_text', text:owner});
  options.edit?.(bindings);
  const active = {id:deployment, versions:[{version_id:version, percentage:options.percent ?? 100}]};
  const live = {id:version, number:74, metadata:{source:'dash', author_email:privateText},
    annotations:{'workers/message':'APP_ORIGIN ' + privateText},
    resources:{bindings, script_runtime:{compatibility_date:'2026-09-08', usage_model:'standard'}}};
  const base = 'accounts/' + account, script = base + '/workers/scripts/harmonious-beta';
  const ok = result => Response.json({success:true, result});
  const requests = [];
  const send = async (url, init) => {
    requests.push({url, init});
    const path = url.slice('https://api.cloudflare.com/client/v4/'.length);
    if (path === 'accounts') return ok(options.accounts ?? [{id:account}]);
    if (path === script + '/deployments') return ok({deployments:[active]});
    if (path === script + '/versions?per_page=1') return ok({items:[{id:options.latest ?? version}]});
    if (path === script + '/versions/' + version) return ok(live);
    if (path === script + '/content/v2') {
      if (options.race) active.id = randomUUID();
      if (options.transport) throw Error(token);
      const parts = new FormData();
      const file = new Blob([module], {type:'application/javascript+module'});
      parts.append('worker.mjs', file, 'worker.mjs');
      if (options.extra) parts.append('extra.mjs', file, 'extra.mjs');
      return new Response(parts);
    }
    if (options.denied?.some(route => path.endsWith(route))) return new Response(privateText, {status:403});
    if (path === base + '/workers/domains?service=harmonious-beta')
      return ok([{hostname:'projectharmonious.app', service:'harmonious-beta', environment:'production'}]);
    if (path === base + '/workers/scripts') return ok([{id:'harmonious-beta', tag}]);
    if (path === base + '/builds/workers/' + tag + '/triggers')
      return Response.json({success:true, result:options.triggers ?? [], result_info:options.info});
    throw Error('Unexpected request');
  };
  const result = await inspectBeta(token, send, options.realDigest ? undefined : digest);
  for (const {url, init} of requests) {
    assert(url.startsWith('https://api.cloudflare.com/client/v4/'));
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.headers.Authorization, 'Bearer ' + token);
  }
  for (const value of [account, tag, owner, token, privateText]) assert(!JSON.stringify(result).includes(value));
  return {result, count:requests.length};
}

assert.equal((await inspectBeta('', () => { throw Error(); })).stage, 'credentials');
assert.equal((await probe()).result.matchesBaseline, true);
assert.equal((await probe({realDigest:true})).result.checks.moduleDigest, false);
assert.equal((await probe({triggers:[{command:privateText}]})).result.matchesBaseline, false);
for (const info of [{total_pages:2}, {total_count:1}]) {
  assert.equal((await probe({info})).result.builds.stage, 'triggers');
}
const domain = '/domains?service=harmonious-beta';
const {result:partial} = await probe({denied:[domain, '/triggers']});
assert.equal(partial.matchesBaseline, false);
assert.deepEqual(partial.domain, {stage:'domain', status:403});
assert.deepEqual(partial.builds, {stage:'triggers', status:403});
for (const denied of [[domain], ['/scripts'], ['/triggers']]) {
  const {result} = await probe({denied});
  assert.equal(result.matchesBaseline, false);
  if (denied[0] === domain) assert.equal(result.builds.triggers, 0);
  else assert.equal(result.domain.apex, true);
}
for (const accounts of [[], [{id:account},{id:tag}], [{id:'../invalid'}]]) {
  const {result,count} = await probe({accounts});
  assert.equal(result.stage, 'account');
  assert.equal(count, 1);
}
assert.equal((await probe({percent:99})).result.stage, 'deployment');
const staged = await probe({latest:randomUUID()});
assert.equal(staged.result.stage, 'unexpected-version');
assert.equal(staged.count, 3);
assert.equal((await probe({race:true})).result.stage, 'changed-during-read');
for (const options of [{transport:true}, {extra:true}]) assert.equal((await probe(options)).result.stage, 'content');
for (const edit of [
  b => b.push({name:'REPORT_ADMIN_ID',type:'plain_text',text:owner}),
  b => b[0].type = 'plain_text',
  b => b.at(-2).text = privateText,
  b => b.at(-1).text = privateText
]) assert.equal((await probe({edit})).result.matchesBaseline, false);
console.log('Read-only Worker checks passed with fixture versions, access denials, binding drift and redaction.');
