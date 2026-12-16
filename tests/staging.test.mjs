import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkStaging} from '../scripts/check-staging.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {AccountAuth} from '../worker/account-auth.mjs';

const beta = {worker:'sample-beta', APP_ORIGIN:'https://beta.example.test',
  SUPABASE_URL:'https://fictionalbetaproject.supabase.co', SIGNUP_MODE:'public'};
const staging = {worker:'sample-test', APP_ORIGIN:'https://test.example.test',
  SUPABASE_URL:'https://fictionaltestproject.supabase.co', SIGNUP_MODE:'invite'};
const futureOrigin = 'https://maps.example.test';
const plan = {beta, staging, futureOrigin};
checkStaging(plan);
checkStaging({beta:{...beta, SIGNUP_MODE:'invite'},
  staging:{...staging, APP_ORIGIN:'https://sample-test.example.workers.dev'}});
const deny = (change, reason) => assert.throws(() => checkStaging({...plan, staging:{...staging, ...change}}), reason);
deny({worker:beta.worker}, /separate Worker/);
deny({worker:'Sample-Beta'}, /lowercase/);
deny({APP_ORIGIN:beta.APP_ORIGIN}, /separate staging origin/);
deny({SUPABASE_URL:beta.SUPABASE_URL}, /separate Supabase/);
deny({SUPABASE_URL:'https://alias.example.test'}, /canonical Supabase/);
deny({APP_ORIGIN:'https://sample-beta.example.workers.dev'}, /named Worker/);
deny({SIGNUP_MODE:'public'}, /invited testers/);
deny({SIGNUP_MODE:'other'}, /explicitly/);
deny({BETA_INVITE_EMAILS:'private@example.test'}, /documented/);
for (const APP_ORIGIN of ['http://test.example.test', 'https://test.example.test/', 'https://beta.example.test:9000',
  'https://name@test.example.test', 'https://test.example.test?key=value', 'https://test.example.test.', 'https://127.0.0.1']) {
  deny({APP_ORIGIN}, /HTTPS app origin/);
}
for (const address of [beta.APP_ORIGIN, staging.APP_ORIGIN, 'https://sample.example.workers.dev']) {
  assert.throws(() => checkStaging({...plan, futureOrigin:address}), /custom origin/);
}
assert.throws(() => checkStaging({...plan, futureOrigin:beta.SUPABASE_URL}), /HTTPS app origin/);
assert.throws(() => checkStaging({staging}), /documented/);

// No user-supplied values, even unrecognized fields or malformed JSON, go into logs.
const cli = input => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/check-staging.mjs', import.meta.url))],
  {input, encoding:'utf8'});
const success = cli(JSON.stringify(plan));
assert.equal(success.status, 0, success.stderr);
assert.match(success.stdout, /No live settings checked/);
for (const input of ['{"private-value"', JSON.stringify({...plan, SUPABASE_SECRET_KEY:'private-value'}),
  JSON.stringify({...plan, futureOrigin:'https://private-value@maps.example.test'})]) {
  const result = cli(input);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /private-value/);
}

// Exercise the Worker contract against the proposed origins. No provider or mail calls.
const calls = [];
const tester = 'invited@example.test';
const request = (config, url, init) => {
  const env = {...config, SUPABASE_PUBLISHABLE_KEY:'fictional', SUPABASE_SECRET_KEY:'fictional', BETA_INVITE_EMAILS:tester};
  const auth = new AccountAuth(env, async url => {calls.push(url);return Response.json({});});
  return handleAccountAPI(new Request(url, init), env, {auth, store:{}});
};
const send = (config, origin, email) => request(config, config.APP_ORIGIN+'/api/auth/code', {
  method:'POST', headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({intent:'signup', email, name:'Fictional tester'})
});
assert.equal((await send(staging, staging.APP_ORIGIN, 'outside@example.test')).status, 403);
assert.equal((await send(staging, beta.APP_ORIGIN, tester)).status, 403);
assert.equal((await send(staging, staging.APP_ORIGIN, tester)).status, 200);
assert.deepEqual(calls, [staging.SUPABASE_URL+'/auth/v1/otp']);

const cutover = {...beta, APP_ORIGIN:futureOrigin};
assert.equal((await request(cutover, beta.APP_ORIGIN+'/api/session')).status, 403);
assert.equal((await send(cutover, beta.APP_ORIGIN, tester)).status, 403);
assert.equal((await send(cutover, futureOrigin, tester)).status, 200);
assert.deepEqual(calls, [staging.SUPABASE_URL+'/auth/v1/otp', beta.SUPABASE_URL+'/auth/v1/otp']);
const cookies = new AccountAuth(cutover).cookies({access_token:'fictional', refresh_token:'fictional', expires_in:3600});
assert.equal(cookies.length, 2);
for (const cookie of cookies) {
  assert.match(cookie, /^__Host-/);
  assert.doesNotMatch(cookie, /Domain=/i);
}
console.log('Staging plan separation, private diagnostics, invited signup and exact-origin cutover checks passed.');
