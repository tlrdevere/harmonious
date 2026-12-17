// Run after building the final Worker. Refuse stale or mixed rehearsal outputs.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';

const digest = data => createHash('sha256').update(data).digest('hex');
const manifest = JSON.parse(await readFile('build/fallback/verified.json', 'utf8'));
const primary = await readFile('build/cloudflare/worker.mjs');
if (!/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    manifest.path !== 'build/fallback/worker-' + manifest.sha256 + '.mjs' ||
    manifest.primarySha256 !== digest(primary) || manifest.sha256 === manifest.primarySha256) {
  throw Error('Rerun the fallback rehearsal with this Worker before packaging.');
}
const fallback = await readFile(manifest.path);
const expected = primary.toString('utf8').replace('harmonious_commit_independent', 'harmonious_commit');
if (digest(fallback) !== manifest.sha256 || !fallback.equals(Buffer.from(expected))) {
  throw Error('The fallback must match the tested Worker except for the strict save operation.');
}
await writeFile('build/cloudflare/fallback.mjs', fallback);
console.log('Both release bundles match the privacy and save rehearsal.');
