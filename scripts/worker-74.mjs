// The dashboard changed APP_ORIGIN without rebuilding the Worker. Both the
// read-only diagnostic and the release job must compare with the same pins.
import {createHash} from 'node:crypto';

export const version = 'eee8597c-ca5a-4d8b-85c0-ebd89723abb2';
export const deployment = 'eac85c21-72e8-4a97-84be-d7f2acf79dbc';
export const moduleDigest = '2fcffe8c21b56cd6d6ee5be0c55ab059334781aec4b4b715e7b04d39748e6160';

export function dashboardChange(live) {
  const annotations = live.annotations;
  return live.id === version && live.number === 74 && live.metadata?.source === 'dash' &&
    typeof annotations?.['workers/message'] === 'string' && annotations['workers/message'].includes('APP_ORIGIN') &&
    !annotations['workers/tag'] && !annotations['workers/commit_sha'];
}

export async function contentDigest(response) {
  try {
    const parts = [...(await response.formData()).values()];
    if (parts.length !== 1 || !(parts[0] instanceof File) ||
        !['application/javascript+module', 'application/javascript', 'text/javascript'].includes(parts[0].type)) throw Error();
    return createHash('sha256').update(new Uint8Array(await parts[0].arrayBuffer())).digest('hex');
  } catch {
    // Multipart parse failures can contain arbitrary response text.
    throw new Error('Expected a single JavaScript module in the Worker content response.');
  }
}
