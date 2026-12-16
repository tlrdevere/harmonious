// Only the separate staging entry imports this module. The two addresses
// come from the checked build, never from a request header or a return URL.
const restricted = {
  'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000', 'x-robots-tag': 'noindex, nofollow',
  'content-security-policy': "default-src 'none'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};

// The browser alone sees fragments. An HTTP redirect could carry arbitrary
// fragments to the new site. Rebuild only recognizable app bookmarks.
const moveScript = String.raw`
const destination = new URL(document.getElementById('destination').href);
const allowed = new Map([
  ['library', /^(maps|comparisons|pods|definitions)$/], ['browse', /^(list|compass)$/],
  ['layout', /^(canvas|outline)$/], ['home', /^1$/],
  ['view', /^(compare|inquiry|argument|dialogue)$/], ['revision', /^[0-9]{1,9}$/],
  ['edge', /^(?:structure:)?[a-zA-Z0-9_-]{1,180}$/]
]);
for (const key of ['map', 'source', 'node', 'comparison', 'proposal', 'entry', 'inference', 'pod']) {
  allowed.set(key, /^[a-zA-Z0-9_-]{1,180}$/);
}
function bookmark(hash) {
  if (hash.length > 2048) return '';
  const route = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(hash.slice(1))) {
    if (route.has(key) || !allowed.get(key)?.test(value)) return '';
    route.set(key, value);
  }
  return route.toString();
}
destination.hash = bookmark(location.hash);
location.replace(destination.href);
`;

function previousAddress(request, path, active) {
  const page = path === '/' || path === '/index.html';
  const script = path === '/move.js';
  if ((!page && !script) || !['GET', 'HEAD'].includes(request.method) || request.headers.has('authorization')) {
    return new Response('This address is no longer active.', {status: 410, headers: restricted});
  }
  const body = script ? moveScript : `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Harmonious has moved</title>
<main><h1>Harmonious has moved</h1><p>Sign in again to open your maps.</p>
<a id="destination" href="${active}/">Continue to Harmonious</a></main>
<script src="/move.js"></script></html>`;
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {...restricted, 'content-type': (script ? 'text/javascript' : 'text/html') + '; charset=utf-8'}
  });
}

export function stagingWorker(app, expected, previous) {
  return {
    async fetch(request, env) {
      if (env.APP_ORIGIN !== expected.APP_ORIGIN || env.SUPABASE_URL !== expected.SUPABASE_URL ||
          env.SIGNUP_MODE !== 'invite' || !env.BETA_INVITE_EMAILS?.trim() ||
          !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
        return new Response('Test installation unavailable.', {status: 503, headers: restricted});
      }
      const {origin, pathname} = new URL(request.url);
      if (origin === previous) return previousAddress(request, pathname, expected.APP_ORIGIN);
      if (origin !== expected.APP_ORIGIN) return new Response('Not found', {status: 404, headers: restricted});
      const response = await app.fetch(request, env);
      const headers = new Headers(response.headers);
      headers.set('x-robots-tag', 'noindex, nofollow');
      return new Response(response.body, {status: response.status, headers});
    }
  };
}
