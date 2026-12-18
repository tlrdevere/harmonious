// Read-only comparison with the December 16 dashboard change. This diagnostic
// cannot upload, authorize a release, or change the promotion allowlist.
import {createHash} from 'node:crypto';
import {betaOrigin} from './beta-origin.mjs';

const worker = 'harmonious-beta';
const version = 'eee8597c-ca5a-4d8b-85c0-ebd89723abb2';
const deployment = 'eac85c21-72e8-4a97-84be-d7f2acf79dbc';
const worker73 = '2fcffe8c21b56cd6d6ee5be0c55ab059334781aec4b4b715e7b04d39748e6160';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const identifier = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const secrets = ['SIGNUP_MODE','SUPABASE_CAPTCHA_ENABLED','SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY','SUPABASE_URL','TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY'];

function settings({bindings, script_runtime: runtime}) {
  const names = [...secrets, 'APP_ORIGIN', 'TEST_ACCOUNT_ADMIN_ID'];
  const binding = name => bindings.find(b => b.name === name);
  return {
    runtime: runtime?.compatibility_date === '2026-09-08' && runtime.usage_model === 'standard' &&
      (runtime.compatibility_flags ?? []).length === 0,
    bindings: bindings.length === names.length && names.every(name =>
      binding(name)?.type === (secrets.includes(name) ? 'secret_text' : 'plain_text')),
    origin: binding('APP_ORIGIN')?.text === betaOrigin,
    organizerIdFormat: uuid(binding('TEST_ACCOUNT_ADMIN_ID')?.text)
  };
}

// Only report fixed labels, validated release IDs, counts and comparison
// results. Even errors, annotations and plain-text bindings can contain secrets.
export async function inspectBeta(token, send, expectedDigest = worker73) {
  let stage = 'credentials', status;
  async function get(label, path, content = false) {
    stage = label;
    status = undefined;
    const response = await send('https://api.cloudflare.com/client/v4/' + path, {
      method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit',
      headers: {Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(20000)
    });
    if (response.status !== 200 || response.redirected) {
      status = response.status;
      await response.body?.cancel();
      throw Error();
    }
    if (content) {
      const parts = [...(await response.formData()).values()];
      if (parts.length !== 1 || !(parts[0] instanceof File) || !parts[0].type.includes('javascript')) throw Error();
      return createHash('sha256').update(new Uint8Array(await parts[0].arrayBuffer())).digest('hex');
    }
    const data = await response.json();
    if (data.success !== true || data.result == null) throw Error();
    // A partial list cannot prove a unique account or the absence of triggers.
    if (label === 'account' || label === 'triggers') {
      const {total_count, total_pages} = data.result_info ?? {};
      if (!Array.isArray(data.result) || total_pages > 1 ||
          (total_count != null && total_count !== data.result.length)) throw Error();
    }
    return data.result;
  }
  const failure = () => ({stage, status});
  async function optional(read) {
    try { return await read(); } catch { return failure(); }
  }
  try {
    if (!token) throw Error();
    const accounts = await get('account', 'accounts');
    if (accounts.length !== 1 || !identifier(accounts[0].id)) throw Error();
    const account = 'accounts/' + accounts[0].id;
    const script = account + '/workers/scripts/' + worker;
    async function snapshot() {
      const {deployments} = await get('deployment', script + '/deployments');
      const active = deployments[0];
      if (!uuid(active.id) || active.versions.length !== 1 || active.versions[0].percentage !== 100 ||
          !uuid(active.versions[0].version_id)) throw Error();
      const {items} = await get('latest', script + '/versions?per_page=1');
      if (!uuid(items[0].id)) throw Error();
      return {deployment: active.id, version: active.versions[0].version_id, latest: items[0].id};
    }
    const before = await snapshot();
    if (before.version !== version || before.deployment !== deployment || before.latest !== version)
      return {...before, stage: 'unexpected-version'};
    const live = await get('version', script + '/versions/' + version);
    if (live.id !== version || live.number !== 74) throw Error();
    const checks = settings(live.resources);
    checks.dashboard = live.metadata?.source === 'dash' &&
      live.annotations?.['workers/message']?.includes('APP_ORIGIN') === true &&
      !live.annotations?.['workers/tag'] && !live.annotations?.['workers/commit_sha'];
    // Content is not version-addressed. Bracket the read and discard it on any change.
    const sha256 = await get('content', script + '/content/v2', true);
    const after = await snapshot();
    if (before.deployment !== after.deployment || before.version !== after.version || before.latest !== after.latest)
      return {stage: 'changed-during-read'};
    checks.moduleDigest = sha256 === expectedDigest;
    const domain = await optional(async () => {
      const domains = await get('domain', account + '/workers/domains?service=' + worker);
      return {apex: domains.some(d => d.hostname === new URL(betaOrigin).hostname &&
        d.service === worker && d.environment === 'production')};
    });
    const builds = await optional(async () => {
      // Workers Builds requires the immutable script tag, not the script name.
      const scripts = await get('worker-tag', account + '/workers/scripts');
      const matches = scripts.filter(s => s.id === worker);
      if (matches.length !== 1 || !identifier(matches[0].tag)) throw Error();
      const list = await get('triggers', account + '/builds/workers/' + matches[0].tag + '/triggers');
      return {triggers: list.length};
    });
    const matchesBaseline = Object.values(checks).every(Boolean) && domain.apex === true && builds.triggers === 0;
    return {...before, checks, domain, builds, matchesBaseline};
  } catch { return failure(); }
}

if (import.meta.main) {
  if (process.argv.length !== 3 || process.argv[2] !== '--read-only') {
    console.error('Use --read-only to compare the Cloudflare beta with the recorded Worker 74 baseline.');
    process.exitCode = 1;
  } else {
    const result = await inspectBeta(process.env.CLOUDFLARE_API_TOKEN, fetch);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.matchesBaseline ? 0 : result.checks ? 2 : 1;
  }
}
