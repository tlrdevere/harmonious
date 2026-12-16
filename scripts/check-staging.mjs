// Offline review of a proposed pair of environments. No provider calls,
// credentials, environment variables, or production deployment code.
import {readFileSync} from 'node:fs';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function fields(record, required, optional = []) {
  check(record && typeof record === 'object' && !Array.isArray(record) &&
    required.every(key => Object.hasOwn(record, key)) &&
    Object.keys(record).every(key => required.includes(key) || optional.includes(key)),
  'Use only the documented staging plan fields. Leave out keys, credentials and invitation lists.');
}

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function appHost(value) {
  // An APP_ORIGIN must round-trip exactly through the Worker's URL check.
  const url = typeof value === 'string' && URL.parse(value);
  check(url && url.protocol === 'https:' && !url.port && url.origin === value &&
    url.hostname.length <= 253 && url.hostname.includes('.') && url.hostname.split('.').every(s => label.test(s)) &&
    !/\.\d+$/.test(url.hostname) && url.hostname !== 'workers.dev' && !/(^|\.)supabase\.co$/.test(url.hostname),
  'Use an exact HTTPS app origin with a DNS name and no port, path or trailing slash.');
  return url.hostname;
}

function target(config) {
  fields(config, ['worker', 'APP_ORIGIN', 'SUPABASE_URL', 'SIGNUP_MODE']);
  const {worker, APP_ORIGIN, SUPABASE_URL, SIGNUP_MODE} = config;
  check(typeof worker === 'string' && label.test(worker), 'Enter the Worker name in lowercase.');
  const host = appHost(APP_ORIGIN);
  if (host.endsWith('.workers.dev')) {
    check(host.split('.').length === 4 && host.startsWith(worker + '.'),
      'The workers.dev address must identify the named Worker.');
  }
  // Compare canonical project URLs. Custom Supabase aliases can mask reuse.
  check(typeof SUPABASE_URL === 'string' && /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(SUPABASE_URL),
    'Use the canonical Supabase project URL with its 20-character project reference.');
  check(['invite', 'public'].includes(SIGNUP_MODE), 'Specify invite or public signup explicitly.');
}

export function checkStaging(plan) {
  fields(plan, ['beta', 'staging'], ['futureOrigin']);
  const {beta, staging} = plan;
  target(beta);
  target(staging);
  check(staging.SIGNUP_MODE === 'invite', 'Limit staging signup to invited testers.');
  check(staging.worker !== beta.worker, 'Choose a separate Worker for staging.');
  check(staging.APP_ORIGIN !== beta.APP_ORIGIN, 'Choose a separate staging origin.');
  check(staging.SUPABASE_URL !== beta.SUPABASE_URL, 'Choose a separate Supabase project for staging.');
  if (Object.hasOwn(plan, 'futureOrigin')) {
    const host = appHost(plan.futureOrigin);
    check(!host.endsWith('.workers.dev') && ![beta.APP_ORIGIN, staging.APP_ORIGIN].includes(plan.futureOrigin),
      'Choose a new custom origin separate from both current addresses.');
  }
}

export function readStagingPlan() {
  check(!process.stdin.isTTY, 'Pipe a nonsecret JSON plan to the script.');
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw new Error('Could not read the plan. Supply valid JSON on standard input.');
  }
}

if (import.meta.main) {
  try {
    check(process.argv.length === 2, 'Pipe a nonsecret JSON plan to node scripts/check-staging.mjs.');
    checkStaging(readStagingPlan());
    console.log('Offline plan passed. Worker names, app origins and Supabase projects differ. Staging requires invitations. No live settings checked.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
