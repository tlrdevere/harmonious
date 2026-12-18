// Build an offline workbench with the same definitions and validation as the
// release command. It has no account client or signing credentials.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {checkReleases} from './review-questionnaire.mjs';

export async function buildEditor(){
  await checkReleases();
  const read=path=>readFile(new URL(path,import.meta.url),'utf8');
  const [index,fonts,base,styles,app]=await Promise.all([
    read('../dist/index.html'),read('../dist/fonts.css'),read('questionnaire-study/style.css'),read('questionnaire-editor/style.css'),
    build({entryPoints:[fileURLToPath(new URL('questionnaire-editor/ui.mjs',import.meta.url))],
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
<title>Questionnaire editor · Harmonious</title>
<style>${fonts}\n${base}\n${styles}</style></head>
<body>
<header><div class="bar">
  <button id="home" aria-label="Questionnaire editor home"><img alt="" src="${logo}" width="38" height="38">Harmonious</button>
  <span class="badge">Offline editor</span>
</div></header>
<main id="editor"><noscript>Enable JavaScript to use the editor.</noscript></main>
<footer>Use fictional answers. Drafts and trials stay in this tab until you reload or leave. Only a proposal you download is saved.</footer>
<script>${script}</script></body></html>`;
}

if(import.meta.main){
  const args=process.argv.slice(2);
  if(args.length&&(args.length!==1||args[0]!=='--snapshot'))throw Error('Use --snapshot only to refresh the checked-in editor.');
  const folder=new URL(args.length?'../docs/phase-6/':'../review/',import.meta.url);
  await mkdir(folder,{recursive:true});
  const file=new URL('Harmonious-questionnaire-editor.html',folder);
  await writeFile(file,await buildEditor());
  console.log('Built '+fileURLToPath(file));
}
