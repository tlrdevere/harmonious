// Only the production job needs credentials. Keep this script dependency-free.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync, readFileSync} from 'node:fs';
import {betaOrigin} from './beta-origin.mjs';
import * as worker74 from './worker-74.mjs';

const repository = 'tlrdevere/harmonious';
const providerCheckPassed = 'Release checks passed. Cloudflare runtime, bindings and designated moderator match. No upload or deployment.';
const release73 = 'e0c9edb060f97d4c084350148f6ab625a194429c';
const worker73 = 'b5d9f156-4830-46e3-a472-2398f85ba194';
// Change only after separate database review, migration and verification.
export const reviewedMigrations = 'b90eb2f262b6ad84d9340a55e8f535f74316ced3';
const inherited = [
  'APP_ORIGIN', 'SIGNUP_MODE', 'SUPABASE_CAPTCHA_ENABLED', 'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY', 'SUPABASE_URL', 'TEST_ACCOUNT_ADMIN_ID', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY'
];
const runtime = {compatibility_date: '2026-09-08', compatibility_flags: [], usage_model: 'standard'};
const validId = value => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
function requireState(ok, message) {
  if (!ok) throw new Error(message);
}

function checkSettings({script_runtime: settings, bindings} = {}, admin, firstUpload = false) {
  requireState(settings?.compatibility_date === runtime.compatibility_date &&
    (settings.compatibility_flags ?? []).length === 0 && settings.usage_model === runtime.usage_model,
  'Unexpected Worker runtime. Review the production settings.');
  const names = firstUpload ? inherited : [...inherited, 'MODERATION_ADMIN_ID'];
  requireState(Array.isArray(bindings) && bindings.length === names.length && names.every(name =>
    bindings.some(b => b.name === name && b.type === (['APP_ORIGIN', 'TEST_ACCOUNT_ADMIN_ID', 'MODERATION_ADMIN_ID'].includes(name) ? 'plain_text' : 'secret_text'))),
  'Unexpected Worker bindings. Review names and types. Report intake must remain disabled.');
  requireState(bindings.find(b => b.name === 'APP_ORIGIN').text === betaOrigin,
    'Unexpected beta origin. Check the production APP_ORIGIN setting.');
  requireState(validId(admin) && bindings.find(b => b.name === 'TEST_ACCOUNT_ADMIN_ID').text === admin &&
    (firstUpload || bindings.find(b => b.name === 'MODERATION_ADMIN_ID').text === admin),
    'Review the designated moderation administrator in the protected environment and Worker.');
}

// Production checkout is pinned to the tested commit, with full history.
export function checkoutState() {
  const git = (...args) => execFileSync('git', args, {
    encoding: 'utf8', windowsHide: true, env: {PATH: process.env.PATH}
  }).trim();
  git('merge-base', '--is-ancestor', release73, 'HEAD');
  return {head: git('rev-parse', 'HEAD'), migrations: git('rev-parse', 'HEAD:supabase/migrations')};
}

export async function promoteBeta(env, checkout, {primary, fallback}, request = fetch) {
  const {RELEASE_OPERATION: operation, GITHUB_SHA: sha, MODERATION_ADMIN_ID: admin,
    VERIFIED_WORKER_SHA256: primaryDigest, VERIFIED_FALLBACK_SHA256: fallbackDigest,
    CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token} = env;
  requireState(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_ACTOR === 'tlrdevere' &&
    env.GITHUB_TRIGGERING_ACTOR === 'tlrdevere' && ['check', 'deploy', 'fallback'].includes(operation),
  'Only a manual owner run from main can promote this beta.');
  requireState(/^[a-f0-9]{40}$/.test(sha) && checkout.head === sha && env.VERIFIED_REVISION === sha,
    'Unexpected checkout revision. Verification and promotion must use the same source.');
  requireState(checkout.migrations === reviewedMigrations,
    'Database migrations changed. Review, apply and verify them separately before updating the release guard.');
  const matches = (bytes, hash) => bytes?.length && createHash('sha256').update(bytes).digest('hex') === hash;
  requireState(matches(primary, primaryDigest) && matches(fallback, fallbackDigest) && primaryDigest !== fallbackDigest,
    'Worker artifact pair does not match the verified builds.');
  const strict = operation === 'fallback';
  const bytes = strict ? fallback : primary, digest = strict ? fallbackDigest : primaryDigest;
  requireState(env.GH_TOKEN, 'GitHub read token required to check main.');

  // Never echo provider response bodies, authorization headers or binding values.
  async function provider(url, key, options) {
    const response = await request(url, {...options, redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: {'User-Agent': 'harmonious-beta-release', Authorization: 'Bearer ' + key, ...options?.headers}})
      .catch(() => { throw new Error('Release API request failed. Inspect provider status before retrying.'); });
    requireState(response.ok && !response.redirected, 'Release API returned HTTP ' + response.status + '. Check access and provider status.');
    return response;
  }
  async function api(url, key, options) {
    const response = await provider(url, key, options);
    return response.json().catch(() => { throw new Error('Invalid release API response.'); });
  }
  async function checkMain() {
    const ref = await api('https://api.github.com/repos/' + repository + '/git/ref/heads/main', env.GH_TOKEN);
    requireState(ref.object?.sha === sha, 'Main moved. Start a fresh run from the latest main commit.');
  }
  await checkMain();
  if (operation === 'check' && !account && !token) {
    return 'Main revision, migration baseline and Worker digest passed. Cloudflare was not checked. Configure both production environment secrets to enable deployment.';
  }
  requireState(/^[0-9a-f]{32}$/.test(account) && token, 'Set both Cloudflare production environment secrets.');
  const script = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/harmonious-beta';
  async function cloudflare(path, options) {
    const result = await api(script + path, token, options);
    requireState(result.success && result.result, 'Cloudflare rejected the release request.');
    return result.result;
  }
  async function current() {
    const {deployments} = await cloudflare('/deployments');
    const live = deployments?.[0], active = live?.versions?.[0];
    requireState(validId(live?.id) && live.versions?.length === 1 && active.percentage === 100 &&
      validId(active.version_id), 'Expected one active Worker version serving 100% of traffic.');
    return {deployment: live.id, version: active.version_id};
  }
  async function latest() {
    // Cloudflare inherits from the most recent upload, even if it was never deployed.
    const {items} = await cloudflare('/versions?per_page=1');
    requireState(validId(items?.[0]?.id), 'Cannot determine the most recent upload.');
    return items[0].id;
  }
  const taggedRelease = v => Number.isSafeInteger(v.number) && v.number > 74 &&
    v.metadata?.source !== 'dash' && v.annotations?.['workers/tag'] === 'harmonious-main';
  const before = await current();
  const live = await cloudflare('/versions/' + before.version);
  const transition = before.version === worker74.version;
  const baseline = transition || live.id === worker73;
  requireState(live.id === before.version && (baseline || taggedRelease(live)),
    'Unrecognized live Worker. Review its provenance and settings before deploying.');
  if (transition) {
    requireState(before.deployment === worker74.deployment && worker74.dashboardChange(live),
      'Unexpected Worker 74 deployment or dashboard change. Review provenance before continuing.');
  }
  // Both original versions lack inspection permission. Require the protected
  // designation before the first upload and verify it again on the staged Worker.
  checkSettings(live.resources, admin, baseline);
  const labels = hash => ({'workers/tag': 'harmonious-main', 'workers/commit_sha': sha,
    'workers/message': 'Verified Worker SHA-256 ' + hash});
  const annotations = labels(digest);
  const sameBuild = (v, expected = annotations) => Object.entries(expected).every(([key, value]) => v.annotations?.[key] === value);
  requireState(!strict || (!baseline && (sameBuild(live, labels(primaryDigest)) || sameBuild(live))),
    'Fallback requires the matching verified release to be live. Review the active version.');
  let candidate = await latest();
  if (transition) {
    // /content/v2 has no version selector. Even a matching interrupted upload
    // would make the content ambiguous while the dashboard version is active.
    const stagedWarning = 'Unexpected staged upload over Worker 74. Reconcile versions before retrying.';
    requireState(candidate === live.id, stagedWarning);
    const response = await provider(script + '/content/v2', token, {method: 'GET', cache: 'no-store', credentials: 'omit'});
    requireState(response.status === 200 && await worker74.contentDigest(response) === worker74.moduleDigest,
      'Worker 74 content differs from the reviewed module.');
    const after = await current();
    requireState(after.deployment === before.deployment && after.version === before.version,
      'Active Worker changed during content verification.');
    candidate = await latest();
    requireState(candidate === live.id, stagedWarning);
  }
  if (candidate === live.id && sameBuild(live)) return 'Verified Worker already live at 100%. Version ' + live.id;
  if (candidate === live.id) {
    if (operation === 'check') return providerCheckPassed;
    const data = new FormData();
    const metadata = {main_module: 'worker.mjs', ...runtime, annotations,
      bindings: [...inherited.map(name => ({name, type: 'inherit'})),
        {name: 'MODERATION_ADMIN_ID', type: 'plain_text', text: admin}]};
    data.set('metadata', new Blob([JSON.stringify(metadata)], {type: 'application/json'}));
    data.set('worker.mjs', new Blob([bytes], {type: 'application/javascript+module'}), 'worker.mjs');
    const uploaded = await cloudflare('/versions?bindings_inherit=strict', {method: 'POST', body: data});
    requireState(validId(uploaded.id) && uploaded.id !== live.id, 'Invalid upload response. Inspect Worker versions.');
    candidate = uploaded.id;
  }
  // Resume a prior interrupted upload only for the same revision and verified bytes.
  const staged = await cloudflare('/versions/' + candidate);
  requireState(staged.id === candidate && taggedRelease(staged) && sameBuild(staged),
    'Unexpected staged Worker. Review uploads and bindings before continuing.');
  checkSettings(staged.resources, admin);
  if (operation === 'check') return 'A matching verified Worker is staged. No changes made.';
  await checkMain();
  const latestUpload = await latest(), active = await current();
  requireState(latestUpload === candidate && active.deployment === before.deployment && active.version === before.version,
    'Another release changed Cloudflare. Review deployments before continuing.');
  const deployment = await cloudflare('/deployments', {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({strategy: 'percentage', versions: [{version_id: candidate, percentage: 100}],
      annotations: {'workers/message': 'Verified main ' + sha}})});
  const after = await current();
  requireState(after.deployment === deployment.id && after.version === candidate,
    'Live version could not be confirmed. Inspect Cloudflare before retrying.');
  return 'Worker ' + candidate + ' now serves 100% of traffic. Deployment ' + after.deployment;
}

if (import.meta.main) {
  const result = await promoteBeta(process.env, checkoutState(), {
    primary: readFileSync('build/cloudflare/worker.mjs'), fallback: readFileSync('build/cloudflare/fallback.mjs')
  });
  console.log(result);
  // A credentials-free check can also exit successfully. Only this exact
  // result confirms the read-only provider checks in the job annotations.
  if (process.env.GITHUB_ACTIONS === 'true' && result === providerCheckPassed)
    console.log('::notice title=Cloudflare check passed::' + providerCheckPassed);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    result + '\n\nCommit `' + process.env.GITHUB_SHA + '`  \nPrimary SHA-256 `' + process.env.VERIFIED_WORKER_SHA256 +
    '`  \nFallback SHA-256 `' + process.env.VERIFIED_FALLBACK_SHA256 + '`\n');
}
