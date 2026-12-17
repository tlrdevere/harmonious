import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cloudflareBundle} from '../scripts/build-cloudflare.mjs';
import {checkFallback} from '../scripts/check-fallback.mjs';

const result=await checkFallback();
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.deepEqual(JSON.parse(await readFile('build/fallback/verified.json','utf8')),result);
assert.equal(result.path,'build/fallback/worker-'+result.sha256+'.mjs');
assert.equal(digest(await readFile(result.path)),result.sha256);
assert.notEqual(result.primarySha256,result.sha256);
assert.equal(digest(await cloudflareBundle()),result.primarySha256);
assert.equal(digest(await cloudflareBundle({strictSaves:true})),result.sha256);
console.log('Packaged fallback verified both ways with blocks, independent copies, access checks and saves.',result);
