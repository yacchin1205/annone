// The review tool's part of the Server: it pairs a view with the device a
// human writes on by hand, and passes the pictures the two exchange. What
// it keeps of a picture is sealed between the two: it holds no key.
import { createHash } from 'node:crypto';

const digest = (text) => createHash('sha256').update(text).digest('base64url');

const MAX_SEALED = 3 * 1024 * 1024;
export const SEALED_MS = 5 * 60 * 1000;
export const SEALED = 'sealed/';
const NAME = /^[A-Za-z0-9_-]{22,64}$/;
const WAYS = { device: { from: 'view', to: 'device' }, view: { from: 'device', to: 'view' } };

// Any page may ask: an application of its own shows a file from an origin
// of its own. What lets one in is the secret it holds, not where it is.
const OPEN = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'cache-control': 'no-store',
};
const answer = (status, body) => (body === undefined
  ? new Response(null, { status, headers: OPEN })
  : Response.json(body, { status, headers: OPEN }));

export async function review(request, bucket, path) {
  if (request.method === 'OPTIONS') return answer(204);
  const [, id, what, way] = /^pairings\/([^/]+)(?:\/(device|pictures\/(device|view)))?$/.exec(path) ?? [];
  if (id === undefined || !NAME.test(id)) return answer(404);
  const bearer = /^Bearer ([A-Za-z0-9_-]{22,64})$/.exec(request.headers.get('authorization') ?? '');
  if (!bearer) return answer(401);
  const holds = digest(bearer[1]);
  const at = `pairings/${id}`;
  const kept = await bucket.get(at);
  const pairing = kept ? await kept.json() : null;

  // The view makes the pairing, and says which token is good now. The one
  // before it stays good until the next: a device that read the code as it
  // was about to change is still opening the page when it has changed.
  if (what === undefined && request.method === 'PUT') {
    const { token } = await request.json();
    if (typeof token !== 'string' || !NAME.test(token)) return answer(400);
    if (pairing && pairing.view !== holds) return answer(403);
    // A device that has joined is not put out by the next token: not one
    // that joined before this was asked, and not one that joins meanwhile.
    if (pairing && pairing.device) return answer(409);
    const next = JSON.stringify({ view: holds, token, before: pairing ? pairing.token : null, device: null });
    const said = await bucket.put(at, next, pairing ? { onlyIf: { etagMatches: kept.etag } } : {});
    return answer(said ? 204 : 409);
  }
  if (!pairing) return answer(404);
  // The view ends the pairing: nothing of it is kept, and the device that
  // asks after it finds none.
  if (what === undefined && request.method === 'DELETE') {
    if (pairing.view !== holds) return answer(403);
    await bucket.delete([at, `${SEALED}${id}/device`, `${SEALED}${id}/view`]);
    return answer(204);
  }

  if (what === 'device') {
    // A device joins with the token of the moment, once: the pairing is
    // written only if no other device joined meanwhile.
    if (request.method === 'POST') {
      const { token, key, proof } = await request.json();
      // Why a device is not let in is told apart: another has joined, or
      // the token is of a code that is no longer good.
      if (pairing.device) return answer(409);
      if (typeof token !== 'string' || ![pairing.token, pairing.before].includes(digest(token))) return answer(410);
      if (typeof key !== 'string' || typeof proof !== 'string' || key.length > 200 || proof.length > 200) return answer(400);
      const joined = await bucket.put(at, JSON.stringify({ view: pairing.view, token: null, before: null, device: { key, proof, holds }, passed: [] }), { onlyIf: { etagMatches: kept.etag } });
      return answer(joined ? 204 : 409);
    }
    // The view asks which device joined.
    if (request.method === 'GET') {
      if (pairing.view !== holds) return answer(403);
      return pairing.device ? answer(200, { key: pairing.device.key, proof: pairing.device.proof }) : answer(204);
    }
  }

  if (way !== undefined && pairing.device) {
    const { from, to } = WAYS[way];
    const holder = (side) => (side === 'view' ? pairing.view : pairing.device.holds);
    const sealedAt = `${SEALED}${id}/${way}`;
    if (request.method === 'PUT') {
      if (holder(from) !== holds) return answer(403);
      const length = Number(request.headers.get('content-length'));
      if (!(length > 0 && length <= MAX_SEALED)) return answer(413);
      // One picture goes each way in a pairing, which is for writing once:
      // more would make of the pairing a channel for whatever two parties
      // please to pass.
      if (pairing.passed.includes(way)) return answer(409);
      await bucket.put(sealedAt, request.body);
      await bucket.put(at, JSON.stringify({ ...pairing, passed: [...pairing.passed, way] }));
      return answer(204);
    }
    // A picture is taken once: it is gone from here when it is.
    if (request.method === 'GET') {
      if (holder(to) !== holds) return answer(403);
      const sealed = await bucket.get(sealedAt);
      if (!sealed || Date.now() - sealed.uploaded.getTime() >= SEALED_MS) return answer(204);
      const bytes = await sealed.arrayBuffer();
      await bucket.delete(sealedAt);
      return new Response(bytes, { headers: { ...OPEN, 'content-type': 'application/octet-stream' } });
    }
  }
  return answer(404);
}
