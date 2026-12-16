// Publish just the two synthetic, self-contained demos. Never copy the workspace.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Missing preview revision');
const destination = new URL('../build/preview/', import.meta.url);
const demos = [
  ['Harmonious-questionnaire.html', 'index.html', 'Example participant A'],
  ['Harmonious-interactions-preview.html', 'discussion.html', 'sample-alex'],
];
await mkdir(destination, { recursive: true });
for (const entry of await readdir(destination, { withFileTypes: true })) {
  if (!entry.isFile() || !demos.some(([, name]) => name === entry.name))
    throw new Error('Preview directory contains unexpected files. Use a fresh build.');
}
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<meta name="harmonious-revision" content="${revision}"><link rel="icon" href="data:,">`;
const bar = `<style>
#preview-bar {background:#143e42;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:4px 18px;flex-wrap:wrap;padding:5px 18px;flex:none;font:13px/1.4 system-ui,sans-serif}
#preview-bar strong {color:#99f5dd;margin-right:8px}
#preview-bar a {color:#fff;text-underline-offset:3px;display:inline-block;padding:5px 0}
#preview-bar nav {display:flex;flex-wrap:wrap;gap:0 16px}
#preview-bar small {color:#bedbdc;font:12px monospace;align-self:center}
@media(max-width:620px){#preview-bar{padding:6px 12px 2px;font-size:12px}#preview-bar nav{width:100%}#preview-bar small{margin-left:auto}}
</style>
<div id="preview-bar">
  <div><strong>Preview</strong>Fictional data. Edits reset on reload.</div>
  <nav aria-label="Preview examples">
    <a href="./index.html">Map</a>
    <a href="./index.html?view=ideas#library=comparisons&amp;browse=ideas">Ideas</a>
    <a href="./index.html?view=compass#library=comparisons&amp;browse=compass">Compass</a>
    <a href="./discussion.html">Discussion</a>
    <small title="Git revision">${revision.slice(0, 7)}</small>
  </nav>
</div>`;
for (const [source, target, marker] of demos) {
  const html = await readFile(new URL('../review/' + source, import.meta.url), 'utf8');
  if (!['<head>', '<body>', 'globalThis.HARMONIOUS_FILE_MODE=true;', marker].every(s => html.includes(s)))
    throw new Error('Expected a standalone example in ' + source);
  await writeFile(new URL(target, destination), html
    .replace('<head>', '<head>' + policy)
    .replace('<body>', '<body>' + bar));
}
console.log('Built fictional preview for ' + revision);
