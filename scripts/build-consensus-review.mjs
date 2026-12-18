// Only the offline, fictional example receives this startup script.
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
execFileSync('python3',['scripts/export-standalone.py'],{cwd:fileURLToPath(root)});
const read=path=>readFile(new URL(path,root),'utf8');
const html=await read('review/Harmonious-questionnaire.html');
const sample=await read('scripts/questionnaire-preview.js');
const example=await read('scripts/phase-8-preview.js');
if(!html.includes(sample)||!html.includes('<head>'))throw Error('Expected the standalone questionnaire preview.');
const head=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex, nofollow"><link rel="icon" href="data:,">`;
const output=html.replace(sample,()=>example).replace('<head>','<head>'+head)
  .replace('Harmonious — Questionnaire Preview','Harmonious — Finding common ground');
await writeFile(new URL('review/Harmonious-consensus.html',root),output.replace(/[ \t]+$/gm,''));
console.log('Built review/Harmonious-consensus.html');
