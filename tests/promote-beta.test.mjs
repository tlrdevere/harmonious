import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {promoteBeta} from '../scripts/promote-beta.mjs';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
assert.equal(config.keep_vars, true, 'Keep dashboard variables on Wrangler uploads');
assert(!config.vars, 'Keep account identifiers and live bindings in the dashboard');

// No provider credentials, git history or live network are needed for these checks.
const bytes = Buffer.from('verified fixture');
const strictBytes = Buffer.from('verified strict fixture');
const owner = randomUUID();
const checkout = {head: 'a'.repeat(40), migrations: '716ae060e5778bb1fedd9c13622e2717681fa1e9'};
const env = {
  GITHUB_REPOSITORY: 'tlrdevere/harmonious', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: checkout.head,
  GITHUB_ACTOR: 'tlrdevere', GITHUB_TRIGGERING_ACTOR: 'tlrdevere', GITHUB_EVENT_NAME: 'workflow_dispatch',
  RELEASE_OPERATION: 'deploy', VERIFIED_REVISION: checkout.head, GH_TOKEN: 'fixture-read', CLOUDFLARE_ACCOUNT_ID: 'b'.repeat(32),
  CLOUDFLARE_API_TOKEN: 'fixture-worker', VERIFIED_WORKER_SHA256: createHash('sha256').update(bytes).digest('hex'),
  MODERATION_ADMIN_ID: owner, VERIFIED_FALLBACK_SHA256: createHash('sha256').update(strictBytes).digest('hex')
};
const bindings = ['SIGNUP_MODE', 'SUPABASE_CAPTCHA_ENABLED', 'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY', 'SUPABASE_URL', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY'].map(name => ({name, type: 'secret_text'}));
bindings.unshift({name: 'APP_ORIGIN', type: 'plain_text', text: 'https://projectharmonious.app'});
bindings.push({name: 'TEST_ACCOUNT_ADMIN_ID', type: 'plain_text', text: owner});
const inspection = {name: 'MODERATION_ADMIN_ID', type: 'plain_text', text: owner};
function fixture() {
  const live = {id: 'b5d9f156-4830-46e3-a472-2398f85ba194', number: 73, resources: {
    script_runtime: {compatibility_date: '2026-09-08', usage_model: 'standard'}, bindings: structuredClone(bindings)}};
  const state = {main: checkout.head, writes: [], live, latest: live, deployment: randomUUID()};
  const ok = result => Response.json({success: true, result});
  async function request(url, options) {
    assert.equal(options.redirect, 'error');
    if (url === 'https://api.github.com/repos/tlrdevere/harmonious/git/ref/heads/main') {
      assert.equal(options.headers.Authorization, 'Bearer fixture-read');
      return Response.json({object: {sha: state.main}});
    }
    const base = 'https://api.cloudflare.com/client/v4/accounts/' + env.CLOUDFLARE_ACCOUNT_ID + '/workers/scripts/harmonious-beta';
    assert(url.startsWith(base));
    assert.equal(options.headers.Authorization, 'Bearer fixture-worker');
    const path = url.slice(base.length);
    if (options.method === 'POST') {
      state.writes.push(path);
      if (path === '/versions?bindings_inherit=strict') {
        const metadata = JSON.parse(await options.body.get('metadata').text());
        assert.deepEqual(metadata.bindings, [...bindings.map(({name}) => ({name, type: 'inherit'}))
          .sort((a, b) => a.name < b.name ? -1 : 1), inspection]);
        assert.equal(metadata.compatibility_date, '2026-09-08');
        assert.deepEqual(metadata.compatibility_flags, []);
        assert.equal(metadata.usage_model, 'standard');
        assert.equal(metadata.annotations['workers/commit_sha'], checkout.head);
        const expected = state.strict ? strictBytes : bytes;
        assert.equal(await options.body.get(metadata.main_module).text(), expected.toString());
        assert.equal(metadata.annotations['workers/message'],'Verified Worker SHA-256 ' + createHash('sha256').update(expected).digest('hex'));
        state.latest = {...structuredClone(state.live), id: randomUUID(), number: state.live.number+1, annotations: metadata.annotations};
        state.latest.resources.bindings = structuredClone([...bindings, inspection]);
        state.afterUpload?.(state);
        return ok(state.latest);
      }
      assert.equal(path, '/deployments');
      assert.deepEqual(JSON.parse(options.body).versions, [{version_id: state.latest.id, percentage: 100}]);
      state.live = state.latest;
      state.deployment = randomUUID();
      return ok({id: state.deployment});
    }
    if (path === '/deployments') return ok({deployments: [{id: state.deployment,
      versions: [{version_id: state.live.id, percentage: 100}]}]});
    if (path === '/versions?per_page=1') return ok({items: [state.latest]});
    if (path === '/versions/' + state.live.id) return ok(state.live);
    assert.equal(path, '/versions/' + state.latest.id);
    return ok(state.latest);
  }
  state.run = (options = {}, revision = checkout, primary = bytes, fallback = strictBytes) => {
    state.strict = options.RELEASE_OPERATION === 'fallback';
    return promoteBeta({...env, ...options}, revision, {primary, fallback}, request);
  };
  return state;
}

const check = {RELEASE_OPERATION: 'check'};
const empty = {CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_API_TOKEN: ''};
const initial = fixture();
assert.match(await initial.run({...check, ...empty}), /Cloudflare was not checked/);
assert.match(await initial.run(check), /designated moderator/);
await assert.rejects(initial.run(empty), /both Cloudflare/);
await assert.rejects(initial.run({GITHUB_REF: 'refs/heads/topic'}), /owner/);
await assert.rejects(initial.run({GITHUB_TRIGGERING_ACTOR: 'other'}), /owner/);
await assert.rejects(initial.run({GITHUB_EVENT_NAME: 'push'}), /owner/);
await assert.rejects(initial.run({VERIFIED_REVISION: 'wrong'}), /revision/);
await assert.rejects(initial.run({}, {...checkout, migrations: 'different'}), /migrations changed/);
await assert.rejects(initial.run({}, checkout, Buffer.from('replaced')), /artifact/);
await assert.rejects(initial.run({}, checkout, bytes, bytes), /artifact/);
await assert.rejects(initial.run({VERIFIED_FALLBACK_SHA256:env.VERIFIED_WORKER_SHA256}, checkout, bytes, bytes), /artifact/);
for (const id of ['', randomUUID(), owner+','+owner]) {
  await assert.rejects(initial.run({MODERATION_ADMIN_ID:id}), /moderation/);
}
const fallback = {RELEASE_OPERATION:'fallback'};
await assert.rejects(initial.run(fallback), /matching verified release/);
initial.main = 'new';
await assert.rejects(initial.run(), /Main moved/);
assert.deepEqual(initial.writes, []);

const drift = fixture();
drift.live.resources.script_runtime.compatibility_flags = ['unexpected'];
await assert.rejects(drift.run(), /runtime/);
drift.live.resources.script_runtime.compatibility_flags = [];
drift.live.resources.bindings.pop();
await assert.rejects(drift.run(), /bindings/);
assert.deepEqual(drift.writes, []);

const upload = '/versions?bindings_inherit=strict';
for (const incorrect of [
  {text:'https://harmonious-beta.tlrdevere.workers.dev'}, {text:'https://projectharmonious.app/'},
  {text:'https://staging.projectharmonious.app'}, {type:'secret_text',text:undefined}
]) {
  const wrong = fixture();
  Object.assign(wrong.live.resources.bindings.find(b => b.name === 'APP_ORIGIN'),incorrect);
  await assert.rejects(wrong.run(), /bindings|origin/);
  assert.deepEqual(wrong.writes,[]);
}
const wrongCandidate = fixture();
wrongCandidate.afterUpload = state => {
  state.latest.resources.bindings.find(b => b.name === 'APP_ORIGIN').text = 'https://other.example.test';
};
await assert.rejects(wrongCandidate.run(), /origin/);
assert.deepEqual(wrongCandidate.writes,[upload]);
const dashboardVersion = fixture();
dashboardVersion.live.id = randomUUID();
dashboardVersion.live.number = 74;
await assert.rejects(dashboardVersion.run(), /Unrecognized live Worker/);
assert.deepEqual(dashboardVersion.writes,[]);
const race = fixture();
race.afterUpload = state => { state.deployment = randomUUID(); };
await assert.rejects(race.run(), /Another release/);
assert.deepEqual(race.writes, [upload]);
const changed = fixture();
changed.afterUpload = state => { state.latest.resources.bindings.at(-1).text = randomUUID(); };
await assert.rejects(changed.run(), /moderation/);
assert.deepEqual(changed.writes, [upload]);
for (const mutate of [
  items => items.pop(),
  items => items.push({...inspection,name:'REPORT_ADMIN_ID'}),
  items => items.at(-1).type='secret_text',
  items => items.push(inspection)
]) {
  const wrong = fixture();
  wrong.afterUpload = state => mutate(state.latest.resources.bindings);
  await assert.rejects(wrong.run(), /bindings/);
  assert.deepEqual(wrong.writes, [upload]);
}
const unexpected = fixture();
unexpected.latest = {...unexpected.live, id: randomUUID()};
await assert.rejects(unexpected.run(), /Unexpected staged/);
assert.deepEqual(unexpected.writes, []);

const interrupted = fixture();
interrupted.afterUpload = state => { state.main = 'changed'; };
await assert.rejects(interrupted.run(), /Main moved/);
interrupted.main = checkout.head;
assert.match(await interrupted.run(check), /staged/);
assert.match(await interrupted.run(), /100%/);
assert.deepEqual(interrupted.writes, [upload, '/deployments']);
const normal = fixture();
assert.match(await normal.run(), /100%/);
assert.match(await normal.run(), /already live/);
assert.deepEqual(normal.writes, [upload, '/deployments']);
// Exercise both directions. A fallback belongs only to the same tested revision.
const previous = normal.live.annotations['workers/commit_sha'];
normal.live.annotations['workers/commit_sha'] = 'd'.repeat(40);
await assert.rejects(normal.run(fallback), /matching verified release/);
normal.live.annotations['workers/commit_sha'] = previous;
await assert.rejects(normal.run(fallback,checkout,bytes,Buffer.from('wrong')), /artifact/);
assert.deepEqual(normal.writes, [upload, '/deployments']);
assert.match(await normal.run(fallback), /100%/);
assert.match(await normal.run(fallback), /already live/);
assert.match(await normal.run(), /100%/);
assert.deepEqual(normal.writes, [upload, '/deployments', upload, '/deployments', upload, '/deployments']);
normal.live.resources.bindings.pop();
await assert.rejects(normal.run(fallback), /bindings/);
console.log('Beta release guards, read-only checks, strict inheritance, promotion and recovery passed.');
