// Reproducible, offline review artifact. Never read a participant workspace.
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
execFileSync('python3',['scripts/export-standalone.py'],{cwd:fileURLToPath(root)});
const read=path=>readFile(new URL(path,root),'utf8');
const sample=await read('scripts/interaction-preview.js');
const example=await read('scripts/phase-7-preview.js');
const html=await read('review/Harmonious-interactions-preview.html');
if(!html.includes(sample)||!sample.trimEnd().endsWith('});'))throw Error('Expected the fictional two-person sample.');
const script=sample.trimEnd().slice(0,-3)+
  '  openPhaseSevenExample(workspaceController,pair,actorLabel,actorSelect);\n});\n'+example;
const head=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex, nofollow"><link rel="icon" href="data:,">`;
const css=`<style>
#phase-seven {position:sticky;top:0;z-index:30;display:flex; flex:0 0 auto; align-items:center; flex-wrap:wrap; gap:6px 20px; background:#073e39; color:white; padding:7px 18px; font-size:14px;}
#phase-seven > div {display:flex; align-items:center; gap:6px;}
#phase-seven span {margin-right:auto;}
#phase-seven label {margin:0;white-space:nowrap;}
#phase-seven select {width:auto;}
body .workspace-files, body .topbar {display:none !important;}
.understanding-review:focus {outline:none;}
body[data-presentation="canvas"] .discussion-popover > header {position:sticky;top:-14px;z-index:2;background:white;padding:6px 0;}
body[data-presentation="canvas"] .understanding-review {scroll-margin-top:60px;}
body[data-presentation="outline"] {scroll-padding-block-start:118px;}
body[data-presentation="outline"] .outline-dialogue-entry {scroll-margin-block-start:118px;}
#phase-seven button,#phase-seven select {padding:5px 12px; min-height:36px; background:white; color:#063f3a; border-radius:7px; border:0; font:inherit;}
#phase-seven :focus-visible {outline:3px solid #ffc86e; outline-offset:2px;}
@media(max-width:650px){#phase-seven {padding:6px 10px;gap:5px;font-size:13px;}#phase-seven > div {flex:auto;}#phase-seven button {flex:1;}#phase-seven select{max-width:9rem;}}
</style>`;
const output=html.replace(sample,()=>script).replace('<head>','<head>'+head).replace('</head>',css+'</head>')
  .replace('Harmonious — Interaction Grammar Preview','Harmonious — Understanding and disagreement');
await writeFile(new URL('review/Harmonious-discussion.html',root),output.replace(/[ \t]+$/gm,''));
console.log('Built review/Harmonious-discussion.html');
