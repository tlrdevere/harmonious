// An offline build only. No credentials, Wrangler commands or beta output paths.
import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {cloudflareBundle} from './build-cloudflare.mjs';
import {checkStaging, readStagingPlan} from './check-staging.mjs';

const first = 'https://harmonious-staging.tlrdevere.workers.dev';
const custom = 'https://staging.projectharmonious.app';

export function stagingTarget(plan, step = 'initial') {
  checkStaging(plan);
  const {beta, staging, futureOrigin} = plan;
  // Comparing two user-supplied names alone would also accept a swapped plan.
  if (beta.worker !== 'harmonious-beta' ||
      beta.APP_ORIGIN !== 'https://harmonious-beta.tlrdevere.workers.dev' ||
      beta.SUPABASE_URL !== 'https://hpjsieqbpnazpnjtyzdv.supabase.co' ||
      staging.worker !== 'harmonious-staging' || staging.APP_ORIGIN !== first ||
      futureOrigin !== 'https://projectharmonious.app') {
    throw Error('Check the beta identity, staging Worker and intended public address against the Phase 4E plan.');
  }
  if (!['initial', 'move', 'return'].includes(step)) throw Error('Choose initial, move or return.');
  const vars = {
    APP_ORIGIN: step === 'move' ? custom : first,
    SUPABASE_URL: staging.SUPABASE_URL,
    SIGNUP_MODE: 'invite'
  };
  const previous = step === 'initial' ? null : step === 'move' ? first : custom;
  return {vars, previous};
}

export async function buildStaging(plan, step, directory) {
  const {vars, previous} = stagingTarget(plan, step);
  const config = {
    name: 'harmonious-staging', main: 'worker.mjs', compatibility_date: '2026-09-08',
    workers_dev: true, preview_urls: false, observability: {enabled: false}, vars
  };
  const app = await cloudflareBundle();
  const entry = `import app from './app.mjs';
import {stagingWorker} from './staging.mjs';
export default stagingWorker(app, ${JSON.stringify(vars)}, ${JSON.stringify(previous)});
`;
  await mkdir(directory, {recursive: true});
  await writeFile(join(directory, 'app.mjs'), app);
  await copyFile(new URL('../worker/staging.mjs', import.meta.url), join(directory, 'staging.mjs'));
  await writeFile(join(directory, 'worker.mjs'), entry);
  await writeFile(join(directory, 'wrangler.jsonc'), JSON.stringify(config, null, 2) + '\n');
  return config;
}

if (import.meta.main) {
  try {
    const step = process.argv[2] ?? 'initial';
    if (process.argv.length > 3) throw Error('Use one step and pipe the plan on standard input.');
    const directory = join('build', 'staging', step);
    const config = await buildStaging(readStagingPlan(), step, directory);
    console.log(`Built ${directory} for ${config.vars.APP_ORIGIN}. No upload, DNS or database change.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
