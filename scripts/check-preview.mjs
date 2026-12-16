import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.HARMONIOUS_PLAYWRIGHT
  ? pathToFileURL(process.env.HARMONIOUS_PLAYWRIGHT).href : 'playwright');
const channel = process.env.HARMONIOUS_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chromium');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: new URL('../', import.meta.url), encoding: 'utf8'
}).trim();
const routes = ['index.html', 'index.html?view=ideas#library=comparisons&browse=ideas',
  'index.html?view=compass#library=comparisons&browse=compass', 'discussion.html'];

// Serve only the two published demos, never the repository or local workspace files.
const files = new Map();
for (const file of ['index.html', 'discussion.html']) {
  files.set('/' + file, await readFile(new URL('../build/preview/' + file, import.meta.url)));
}
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/favicon.ico') return res.writeHead(204).end();
  if (!files.has(path)) return res.writeHead(404).end();
  res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(files.get(path));
});

async function checkPage(browser, viewport, route) {
  const phone = viewport.width < 640;
  const context = await browser.newContext({
    viewport, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  const errors = [];
  const url = origin + '/' + route;
  const label = viewport.width + 'px ' + route;
  // These are self-contained files. Block unexpected requests before they leave the browser.
  await context.route('**/*', handler => {
    const request = handler.request();
    if (request.isNavigationRequest() && request.url() === url.split('#')[0]) return handler.continue();
    errors.push('Unexpected request ' + request.url());
    return handler.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  try {
    const response = await page.goto(url);
    assert.equal(response.status(), 200, label);
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy" i]').getAttribute('content');
    assert.match(csp, /(?:^|;)\s*connect-src\s+'none'\s*(?:;|$)/i, label);
    assert.match(csp, /(?:^|;)\s*font-src\s+data:\s*(?:;|$)/i, label);
    // Loading each face catches both invalid data URLs and missing declarations.
    const faces = await page.evaluate(async () => {
      const styles = ['600 16px "DM Sans"', '500 32px Newsreader', 'italic 500 32px Newsreader'];
      return Promise.all(styles.map(async style => (await document.fonts.load(style)).map(face => face.style)));
    });
    assert.deepEqual(faces, [['normal'], ['normal'], ['italic']], label);
    const bar = page.locator('#preview-bar');
    await bar.waitFor();
    assert.equal(await page.locator('meta[name="harmonious-revision"]').getAttribute('content'), revision, label);
    assert.deepEqual(await bar.locator('a:visible').evaluateAll(links => links.map(a => a.href)),
      routes.map(path => origin + '/' + path), label);
    if (route === 'discussion.html') {
      await page.locator('#interaction-preview-actor').waitFor();
      for (const title of ['Evening meetings are easier to attend', 'Daytime meetings work for many members']) {
        await page.getByText(title, {exact: true}).filter({visible: true}).first().waitFor();
      }
    } else if (route === 'index.html') {
      await page.locator('#map-questionnaire').waitFor();
    } else if (route.includes('browse=ideas')) {
      await page.locator('#discovery-ideas[aria-pressed=true]').waitFor();
      const first = page.locator('.idea-card').first();
      const title = await first.locator('h2').innerText();
      assert.doesNotMatch(await first.innerText(), /Example participant|Sample map/, label);
      await first.locator('summary').click();
      await first.getByText('Sample map A', {exact:true}).waitFor();
      await first.locator('.idea-open').click();
      await page.locator('#back-to-ideas').waitFor();
      assert.equal(await page.locator('#reference-detail h2').innerText(), title, label);
      await page.locator('#back-to-ideas').click();
      await first.getByText('Sample map A', {exact:true}).waitFor();
    } else {
      const points = page.locator('.compass-point:visible');
      await points.nth(1).waitFor();
      assert.equal(await points.count(), 2, label);
    }
    const [width, content] = await page.evaluate(async () => {
      await document.fonts.ready;
      return [document.documentElement.clientWidth, document.documentElement.scrollWidth];
    });
    assert(width <= viewport.width && content <= width, label + ' overflowed to ' + content + 'px');
    assert.deepEqual(errors, [], label);
    console.log('Passed', label);
  } catch (error) {
    console.error(label, ...errors);
    throw error;
  } finally {
    await context.close();
  }
}

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({headless: true, channel});
  for (const viewport of [{width: 390, height: 844}, {width: 1366, height: 900}]) {
    for (const route of routes) await checkPage(browser, viewport, route);
  }
} finally {
  server.close();
  await browser?.close();
}
