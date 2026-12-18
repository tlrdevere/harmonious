import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as worker74 from '../scripts/worker-74.mjs';
import {promoteBeta,reviewedMigrations} from '../scripts/promote-beta.mjs';
import {migrationInventory,checkPair} from '../scripts/check-release-readiness.mjs';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
assert.equal(config.keep_vars, true, 'Keep dashboard variables on Wrangler uploads');
assert(!config.vars, 'Keep account identifiers and live bindings in the dashboard');

// No provider credentials, git history or live network are needed for these checks.
const bytes = Buffer.from('verified fixture');
const strictBytes = Buffer.from('verified strict fixture');
const owner = randomUUID();
const checkout = {head: 'a'.repeat(40), migrations: '716ae060e5778bb1fedd9c13622e2717681fa1e9'};
assert.equal(reviewedMigrations,checkout.migrations);

// One-file tree ID from git hash-object. No Git history, hosting credentials
// or production exports are necessary for the development diagnostic.
const reviewed='bb6d059e7d009874a7f94f70ebedf2bf7df6440e';
const first='100644 blob '+'a'.repeat(40)+'\t20260101000000_initial.sql\0';
const next='100644 blob '+'b'.repeat(40)+'\t20260102000000_next.sql\0';
assert.deepEqual(migrationInventory(first,reviewed).pending,[]);
const inventory=migrationInventory(first+next,reviewed);
assert.deepEqual(inventory.pending,['20260102000000_next.sql']);
assert.equal(inventory.reviewedCount,1);
assert.equal(inventory.total,2);
assert.notEqual(inventory.tree,reviewed);
for(const changed of [
  next, first.replace('initial','changed'), first.replace('aaa','bbb'),next+first,
  first+next.replace('02000000','01000000'),first+next.replace('100644','120000')
])assert.throws(()=>migrationInventory(changed,reviewed),/history|timestamps|ordinary SQL/);

const primary=Buffer.from('call harmonious_commit_independent');
const strict=Buffer.from('call harmonious_commit');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const rehearse=(a,b)=>({primarySha256:digest(a),sha256:digest(b),path:'build/fallback/worker-'+digest(b)+'.mjs'});
const pair=rehearse(primary,strict);
assert.deepEqual(checkPair(pair,primary,strict,primary,strict),{
  primarySha256:digest(primary),fallbackSha256:digest(strict)});
assert.throws(()=>checkPair(pair,strict,primary,primary,strict),/rehearsal/);
assert.throws(()=>checkPair(pair,primary,strict,bytes,strict),/checkout/);
assert.throws(()=>checkPair(pair,primary,strict,primary,bytes),/checkout/);
assert.throws(()=>checkPair(rehearse(primary,bytes),primary,bytes,primary,bytes),/changes more/);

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
function fixture(promote = promoteBeta) {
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
    if (path === '/content/v2') {
      assert.equal(options.method, 'GET');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'omit');
      state.duringContent?.(state);
      if (state.response) return state.response();
      const parts = new FormData();
      const file = new Blob([state.source], {type: state.mime ?? 'application/javascript+module'});
      parts.append('worker.mjs', file, 'worker.mjs');
      if (state.extra) parts.append('extra.mjs', file, 'extra.mjs');
      return new Response(parts);
    }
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
        state.latest = {...structuredClone(state.live), metadata: {source: 'api'}, id: randomUUID(), number: Math.max(74, state.live.number) + 1, annotations: metadata.annotations};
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
    return promote({...env, ...options}, revision, {primary, fallback}, request);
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
// A successful local rehearsal cannot authorize a pending migration. Every
// operation must stop before even the first external request.
for(const operation of ['check','deploy','fallback']){
  let calls=0;
  await assert.rejects(promoteBeta({...env,RELEASE_OPERATION:operation},
    {...checkout,migrations:inventory.tree},{primary:bytes,fallback:strictBytes},
    async()=>{calls++;throw Error('Unexpected request');}),/migrations changed/);
  assert.equal(calls,0);
}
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

// A dashboard upload cannot masquerade as a release by copying its labels.
// Version number 74 is already assigned to the specific dashboard change.
for (const mutate of [v => v.metadata.source = 'dash', v => v.number = 74]) {
  const staged = fixture();
  staged.afterUpload = state => mutate(state.latest);
  await assert.rejects(staged.run(), /Unexpected staged/);
  await assert.rejects(staged.run(check), /Unexpected staged/);
  staged.live = staged.latest;
  await assert.rejects(staged.run(), /Unrecognized live Worker/);
  assert.deepEqual(staged.writes, [upload]);
}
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

// The production job has no digest override. Test the real pin first, then
// exercise success with a small module in a disposable copy of the job.
const source = Buffer.from('export default {}\r\n');
function dashboard(promote) {
  const f = fixture(promote);
  Object.assign(f.live, {id: 'eee8597c-ca5a-4d8b-85c0-ebd89723abb2', number: 74,
    metadata: {source: 'dash'}, annotations: {'workers/message': 'Updated APP_ORIGIN'}});
  f.deployment = 'eac85c21-72e8-4a97-84be-d7f2acf79dbc';
  f.source = source;
  return f;
}
assert.equal(worker74.moduleDigest, '2fcffe8c21b56cd6d6ee5be0c55ab059334781aec4b4b715e7b04d39748e6160');
const pinned = dashboard();
await assert.rejects(pinned.run(), /differs from the reviewed module/);
await assert.rejects(pinned.run(fallback), /matching verified release/);
await assert.rejects(pinned.run({...check, MODERATION_ADMIN_ID: randomUUID()}), /moderation/);
assert.deepEqual(pinned.writes, []);

async function fixturePromoter() {
  const dir = mkdtempSync(join(tmpdir(), 'harmonious-release-'));
  try {
    for (const file of ['promote-beta.mjs', 'beta-origin.mjs']) {
      copyFileSync(new URL('../scripts/' + file, import.meta.url), join(dir, file));
    }
    const pins = readFileSync(new URL('../scripts/worker-74.mjs', import.meta.url), 'utf8');
    writeFileSync(join(dir, 'worker-74.mjs'), pins.replace(worker74.moduleDigest, digest(source)));
    return (await import(pathToFileURL(join(dir, 'promote-beta.mjs')))).promoteBeta;
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
const simulate = await fixturePromoter();
for (const [change, message] of [
  [f => f.live.id = randomUUID(), /Unrecognized/],
  [f => f.deployment = randomUUID(), /Unexpected Worker 74/],
  [f => f.live.number++, /Unexpected Worker 74/],
  [f => f.live.metadata.source = 'api', /Unexpected Worker 74/],
  [f => f.live.annotations['workers/tag'] = 'harmonious-main', /Unexpected Worker 74/],
  [f => f.live.annotations['workers/commit_sha'] = checkout.head, /Unexpected Worker 74/],
  [f => f.live.annotations['workers/message'] = 'other', /Unexpected Worker 74/],
  [f => f.live.resources.bindings[0].text = 'https://example.invalid', /origin/],
  [f => f.live.resources.bindings.push(inspection), /bindings/],
  [f => f.live.resources.bindings.push({...inspection, name: 'REPORT_ADMIN_ID'}), /bindings/],
  [f => f.live.resources.script_runtime.compatibility_flags = ['other'], /runtime/],
  [f => f.source = source.subarray(1), /differs/],
  [f => f.extra = true, /single JavaScript module/],
  [f => f.mime = 'text/plain', /single JavaScript module/],
  [f => f.response = () => new Response('private text'), /single JavaScript module/],
  [f => f.response = () => new Response('private text', {status: 403}), /HTTP 403/],
  [f => f.response = () => { throw Error('private text'); }, /request failed/],
  [f => f.latest = {id: randomUUID()}, /staged upload/],
  [f => f.duringContent = s => s.deployment = randomUUID(), /changed during/],
  [f => f.duringContent = s => s.live.id = randomUUID(), /changed during/],
  [f => f.duringContent = s => s.latest = {id: randomUUID()}, /staged upload/]
]) {
  const f = dashboard(simulate);
  change(f);
  await assert.rejects(f.run(), error => message.test(error.message) && !error.message.includes('private text'));
  assert.deepEqual(f.writes, []);
}
const exact = dashboard(simulate);
assert.match(await exact.run(check), /No upload/);
assert.deepEqual(exact.writes, []);
assert.match(await exact.run(), /100%/);
assert.match(await exact.run(), /already live/);
assert.match(await exact.run(fallback), /100%/);
assert.deepEqual(exact.writes, [upload, '/deployments', upload, '/deployments']);

const stopped = dashboard(simulate);
stopped.afterUpload = f => f.main = 'changed';
await assert.rejects(stopped.run(), /Main moved/);
stopped.main = checkout.head;
for (const options of [check, {}]) await assert.rejects(stopped.run(options), /staged upload/);
assert.deepEqual(stopped.writes, [upload]);
console.log('Beta release guards, pinned Worker 74 transition, strict inheritance, promotion and recovery passed.');
