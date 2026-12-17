// A self-contained design study. Keep it out of both application bundles.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

export async function buildStudy(){
  const read=path=>readFile(new URL(path,import.meta.url),'utf8');
  const [index,fonts,compass,styles,app]=await Promise.all([
    read('../dist/index.html'),read('../dist/fonts.css'),read('../dist/compass.css'),read('questionnaire-study/style.css'),
    build({entryPoints:[fileURLToPath(new URL('questionnaire-study/ui.mjs',import.meta.url))],
      bundle:true,format:'iife',platform:'browser',target:'es2022',write:false,charset:'utf8'})
  ]);
  const logo=index.match(/<img class="brand-logo" src="(data:image\/webp;base64,[^"]+)"/)?.[1];
  if(!logo)throw Error('Missing Harmonious logo.');
  const script=app.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
  const hash=createHash('sha256').update(script).digest('base64');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">
<title>Questionnaires · Harmonious</title>
<style>${fonts}\n${compass}\n${styles}</style></head>
<body>
<header><div class="bar">
  <button id="home" aria-label="Questionnaire library"><img alt="" src="${logo}" width="38" height="38">Harmonious</button>
  <span class="badge">Offline preview</span>
</div></header>
<main id="study"><noscript>Enable JavaScript to try this preview.</noscript></main>
<footer>Use fictional answers. Nothing leaves this tab. Reload to clear all drafts, answers and feedback.</footer>
<script>${script}</script></body></html>`;
}

if(import.meta.main){
  // Keep one portable review copy with the design notes. The default build
  // only writes to the ignored review directory like the existing demos.
  const args=process.argv.slice(2);
  if(args.length&&(args.length!==1||args[0]!=='--snapshot'))throw Error('Use --snapshot to update the design study.');
  const folder=new URL(args.length?'../docs/phase-6/':'../review/',import.meta.url);
  await mkdir(folder,{recursive:true});
  const file=new URL('Harmonious-questionnaire-study.html',folder);
  await writeFile(file,await buildStudy());
  console.log('Built '+fileURLToPath(file));
}
