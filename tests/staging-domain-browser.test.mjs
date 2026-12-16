// Exercise the separate staging build with all HTTPS requests intercepted locally.
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildStaging, stagingTarget} from '../scripts/build-staging.mjs';
import {checkAvailability} from '../scripts/check-availability.mjs';

const plan = JSON.parse(await readFile(new URL('../ops/staging/plan.example.json',import.meta.url),'utf8'));
assert.throws(() => stagingTarget(plan), 'The unconfirmed template must fail closed.');
const {beta, staging} = plan;
const formerOrigin = 'https://harmonious-beta.tlrdevere.workers.dev';
assert.equal(beta.APP_ORIGIN, 'https://projectharmonious.app');
staging.SUPABASE_URL = 'https://fictionaltestproject.supabase.co';
assert.throws(() => stagingTarget({...plan,beta:{...beta,APP_ORIGIN:formerOrigin}}), /identity/);
const first = staging.APP_ORIGIN;
const custom = 'https://staging.projectharmonious.app';
const secrets = {SUPABASE_PUBLISHABLE_KEY:'simulated-pub', SUPABASE_SECRET_KEY:'simulated-secret',
  BETA_INVITE_EMAILS:'person@example.test'};
for (const patch of [{SIGNUP_MODE:'public'}, {SUPABASE_URL:beta.SUPABASE_URL},
  {APP_ORIGIN:beta.APP_ORIGIN}, {worker:beta.worker}, secrets]) {
  assert.throws(() => stagingTarget({...plan, staging:{...staging,...patch}}));
}
assert.throws(() => stagingTarget({...plan, beta:{...beta, SUPABASE_URL:staging.SUPABASE_URL},
  staging:{...staging, SUPABASE_URL:beta.SUPABASE_URL}}), /identity/);
assert.throws(() => stagingTarget(plan, 'deploy'));

const {chromium} = await import(process.env.HARMONIOUS_PLAYWRIGHT ? pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT) : 'playwright');
const browser = await chromium.launch({headless:true, channel:process.env.HARMONIOUS_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chromium')});
const directory = await mkdtemp(join(tmpdir(), 'harmonious-staging-'));
const originalFetch = globalThis.fetch;
const errors = [];
try {
  globalThis.fetch = async () => {errors.push('Unexpected network request'); throw Error('Offline rehearsal');};
  for (const [step, active, previous] of [['initial',first,null],['move',custom,first],['return',first,custom]]) {
    const target = join(directory,step);
    await buildStaging(plan,step,target);
    const config = JSON.parse(await readFile(join(target,'wrangler.jsonc'),'utf8'));
    assert.equal(config.name,staging.worker);
    assert.deepEqual(config.vars,{APP_ORIGIN:active, SUPABASE_URL:staging.SUPABASE_URL, SIGNUP_MODE:'invite'});
    assert.equal(config.preview_urls,false);
    assert(!config.routes && !config.route && !config.build);
    const worker = (await import(pathToFileURL(join(target,config.main)))).default;
    const env = {...config.vars,...secrets};
    const send = request => worker.fetch(request,env);
    assert.deepEqual(await checkAvailability({origin:active,expectedSignup:'invite',send}),{ok:true});
    for (const patch of [{SIGNUP_MODE:'public'}, {SUPABASE_URL:beta.SUPABASE_URL}, {APP_ORIGIN:beta.APP_ORIGIN},
      {SUPABASE_SECRET_KEY:''}, {BETA_INVITE_EMAILS:''}]) {
      const result = await worker.fetch(new Request(active+'/api/session'),{...env,...patch});
      assert.equal(result.status,503);
      assert.doesNotMatch(await result.text(), /simulated|@|supabase/);
    }
    for (const address of [formerOrigin,beta.APP_ORIGIN,'https://www.projectharmonious.app']) {
      assert.equal((await send(new Request(address))).status,404);
    }
    assert.equal((await send(new Request(active+'/api/workspace'))).status,401);
    if (!previous) {
      assert.equal((await send(new Request(custom))).status,404);
      continue;
    }
    for (const [path,method] of [['/api/session','GET'],['/api/auth/verify','POST'],['/api/workspace','PUT'],
      ['/','POST'],['/app.mjs','GET'],['/unrelated','GET']]) {
      const response = await send(new Request(previous+path,{method}));
      assert.equal(response.status,410);
      assert(!response.headers.has('location') && !response.headers.has('set-cookie'));
    }
    assert.equal((await send(new Request(previous,{headers:{authorization:'Bearer simulated'}}))).status,410);
    const context = await browser.newContext({serviceWorkers:'block'});
    await context.addCookies([{name:'__Host-old',value:'local-cookie',url:previous,secure:true,httpOnly:true}]);
    let sawCookie = false;
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), headers = await request.allHeaders();
      if (![active, previous].includes(url.origin) || request.method() !== 'GET') {
        errors.push('Unexpected browser destination');
        return route.abort();
      }
      if (url.origin === previous && headers.cookie?.includes('__Host-old=local-cookie')) sawCookie = true;
      if (url.origin === active && (headers.cookie || headers.authorization || url.search ||
          (request.isNavigationRequest() && headers.referer))) errors.push('A parameter or credential followed the move');
      const response = await send(new Request(request.url(),{headers}));
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(error.message));
    for (const [oldHash,expected] of [
      ['map=sample&node=child&layout=outline','map=sample&node=child&layout=outline'],
      ['comparison=pair&view=inquiry&entry=discussion-1','comparison=pair&view=inquiry&entry=discussion-1'],
      ['comparison=pair&map=sample&edge=structure%3Achild','comparison=pair&map=sample&edge=structure%3Achild'],
      ['library=comparisons&browse=compass','library=comparisons&browse=compass'],
      ['map=sample&access_token=simulated',''],
      ['access_token=simulated&map=sample',''], ['map=sample&map=other',''], ['map=https%3A%2F%2Fexample.test','']
    ]) {
      await page.goto(previous+'/index.html?code=discard#'+oldHash,{waitUntil:'commit'});
      await page.waitForURL(active+'/'+(expected ? '#'+expected : ''));
      await page.locator(expected ? '#account-email' : '#home-signin').waitFor();
      assert.equal(await page.evaluate(() => document.referrer),'');
    }
    assert(sawCookie,'The old site should have received its own cookie.');
    await context.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Separate staging builds passed for invite-only access, address changes, bookmarks, sign-in and rollback.');
} finally {
  globalThis.fetch = originalFetch;
  await browser.close();
  await rm(directory,{recursive:true,force:true});
}
