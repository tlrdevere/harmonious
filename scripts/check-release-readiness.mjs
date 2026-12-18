// Offline diagnostic only. Do not request credentials or change the reviewed
// migration tree. Run after node scripts/verify.mjs on a clean checkout.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {reviewedMigrations} from './promote-beta.mjs';

function check(ok,message){
  if(!ok)throw Error(message);
}

// Find the reviewed tree among the chronological prefixes of HEAD. A shallow
// checkout still has the blob IDs. Compare names, modes and contents without
// fetching an older commit or writing any Git objects.
export function migrationInventory(listing,reviewed=reviewedMigrations){
  const files=[],entries=[];
  let count=0,tree;
  for(const entry of listing.split('\0')){
    if(!entry)continue;
    const parsed=/^100644 blob ([a-f0-9]{40})\t(\d{14}_[a-z0-9_]+\.sql)$/.exec(entry);
    check(parsed,'Expected only ordinary SQL migrations with timestamped names.');
    const [,blob,name]=parsed;
    check(!files.length||files.at(-1).slice(0,14)<name.slice(0,14),
      'Migration timestamps must be unique and increasing.');
    files.push(name);
    entries.push(Buffer.from('100644 '+name+'\0'),Buffer.from(blob,'hex'));
    const content=Buffer.concat(entries);
    tree=createHash('sha1').update('tree '+content.length+'\0').update(content).digest('hex');
    if(tree===reviewed)count=files.length;
  }
  check(count,'The reviewed database history changed, is out of order or is missing.');
  return {tree,reviewed,reviewedCount:count,total:files.length,pending:files.slice(count)};
}

const sha256=data=>createHash('sha256').update(data).digest('hex');
export function checkPair(manifest,primary,fallback,rebuiltPrimary,rebuiltFallback){
  const primarySha256=sha256(primary),fallbackSha256=sha256(fallback);
  check(primarySha256!==fallbackSha256&&primarySha256===manifest.primarySha256&&
    fallbackSha256===manifest.sha256&&manifest.path==='build/fallback/worker-'+fallbackSha256+'.mjs',
  'The packaged Workers differ from the pair in the local fallback rehearsal.');
  check(sha256(rebuiltPrimary)===primarySha256&&sha256(rebuiltFallback)===fallbackSha256,
    'The packaged Workers differ from this checkout. Rerun the release checks.');
  check(primary.toString('utf8').replace('harmonious_commit_independent','harmonious_commit')===
    fallback.toString('utf8'),'The fallback changes more than the save-mode selector.');
  return {primarySha256,fallbackSha256};
}

const git=(...args)=>execFileSync('git',['--no-optional-locks',...args],{
  encoding:'utf8',windowsHide:true,env:{PATH:process.env.PATH}
});
function revision(){
  check(!git('status','--porcelain','--untracked-files=all'),
    'The checkout has local changes. Use a clean revision for release diagnostics.');
  return git('rev-parse','HEAD').trim();
}

async function main(){
  check(process.argv.length===2,'Run node scripts/check-release-readiness.mjs without arguments.');
  const head=revision();
  const migrations=migrationInventory(git('ls-tree','-z',head+':supabase/migrations'));
  check(migrations.tree===git('rev-parse',head+':supabase/migrations').trim(),
    'The migration list does not match the committed tree.');
  const {cloudflareBundle}=await import('./build-cloudflare.mjs');
  const workers=checkPair(
    JSON.parse(await readFile('build/fallback/verified.json','utf8')),
    await readFile('build/cloudflare/worker.mjs'),
    await readFile('build/cloudflare/fallback.mjs'),
    await cloudflareBundle(),await cloudflareBundle({strictSaves:true}));
  check(revision()===head,'The checkout changed while checking the artifacts.');
  const blocked=migrations.pending.length>0;
  console.log(JSON.stringify({head,migrations,workers,
    migrationGuard:blocked?'blocked':'matches',hostedChecks:'not performed'},null,2));
  if(blocked)process.exitCode=2;
}

if(import.meta.main){
  main().catch(error=>{
    console.error(error.code==='ENOENT'?'Missing local tools or release artifacts. Run node scripts/verify.mjs first.':error.message);
    process.exitCode=1;
  });
}
