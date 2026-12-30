import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';

// Desktop and GitHub CI open the export from disk. Restricted cloud browsers
// can run the same self-contained HTML, including reloads, over loopback.
export async function openPortable(page, filename) {
  if (!/^Harmonious-(radial|interactions-preview|discussion|consensus|oak-street|civic-forum)\.html$/.test(filename)) {
    throw new Error('Unexpected standalone example');
  }
  const file = new URL('../review/' + filename, import.meta.url);
  const transport = process.env.HARMONIOUS_PREVIEW_TRANSPORT || 'file';
  if (transport === 'file') return page.goto(file.href);
  if (transport !== 'http') throw new Error('Expected HARMONIOUS_PREVIEW_TRANSPORT=file or http');

  const html = await readFile(file);
  const server = createServer((req, res) => {
    if (req.url === '/favicon.ico') return res.writeHead(204).end();
    if (req.method !== 'GET' || req.url !== '/' + filename) return res.writeHead(404).end();
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  server.unref();
  const close = () => server.close();
  page.once('close', close);
  try {
    const response = await page.goto('http://127.0.0.1:' + server.address().port + '/' + filename);
    if (response?.status() !== 200) throw new Error('Failed to load ' + filename);
    return response;
  } catch (error) {
    page.off('close', close);
    close();
    throw error;
  }
}
