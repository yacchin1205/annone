// The review tool as its comment says it: it pairs a view with one device
// and passes the pictures the two seal for each other, of which it reads
// nothing. The Worker is the real one; the view and the device are played
// here, with what the two really share to seal and open.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestHarness } from 'wrangler';
import { digest, keyPair, proof, sealing, secret, TO_DEVICE, TO_VIEW } from 'annone/sealing.js';

let worker, url;
before(async () => {
  worker = createTestHarness({ workers: [{ configPath: new URL('../wrangler.jsonc', import.meta.url).pathname }] });
  ({ url } = await worker.listen());
});
after(() => worker.close());

const ask = (holder, method, path, body) => fetch(`${url.origin}/review/pairings/${path}`, {
  method,
  headers: { authorization: `Bearer ${holder}` },
  body: body instanceof Uint8Array ? body : body && JSON.stringify(body),
});

// A view that has made a pairing, with the token good now.
async function view() {
  const it = { id: secret(16), holds: secret(16), token: secret(16), auth: secret(32), keys: await keyPair() };
  assert.equal((await ask(it.holds, 'PUT', it.id, { token: await digest(it.token) })).status, 204);
  return it;
}

test('a view and a device pair with a token good once, and exchange pictures the review tool cannot read', async () => {
  const pc = await view();
  assert.equal((await ask(pc.holds, 'GET', `${pc.id}/device`)).status, 204);

  const tablet = { holds: secret(16), keys: await keyPair() };
  const joining = { token: pc.token, key: tablet.keys.publicKey, proof: await proof(pc.auth, tablet.keys.publicKey) };
  assert.equal((await ask(tablet.holds, 'POST', `${pc.id}/device`, { ...joining, token: secret(16) })).status, 410, 'a token that is not the one of the moment');
  assert.equal((await ask(tablet.holds, 'POST', `${pc.id}/device`, joining)).status, 204);
  assert.equal((await ask(secret(16), 'POST', `${pc.id}/device`, joining)).status, 409, 'the token a second time');

  // The view learns which device joined, and that it read the view's code.
  const joined = await (await ask(pc.holds, 'GET', `${pc.id}/device`)).json();
  assert.equal(joined.proof, await proof(pc.auth, joined.key));
  const atView = await sealing(pc.keys.privateKey, joined.key, pc.id);
  const atDevice = await sealing(tablet.keys.privateKey, pc.keys.publicKey, pc.id);

  const shown = new Blob(['the file as the human sees it'], { type: 'image/png' });
  const sealed = await atView.seal(TO_DEVICE, shown);
  assert.ok(!Buffer.from(sealed).includes('the file as the human sees it'));
  assert.equal((await ask(pc.holds, 'PUT', `${pc.id}/pictures/device`, sealed)).status, 204);
  assert.equal((await ask(secret(16), 'GET', `${pc.id}/pictures/device`)).status, 403, 'a stranger');
  assert.equal((await ask(pc.holds, 'GET', `${pc.id}/pictures/device`)).status, 403, 'the view, of what is for the device');
  const taken = await ask(tablet.holds, 'GET', `${pc.id}/pictures/device`);
  assert.deepEqual(new Uint8Array(await taken.arrayBuffer()), sealed, 'what the review tool passes is what was sealed');
  const opened = await atDevice.open(TO_DEVICE, sealed);
  assert.equal(opened.type, 'image/png');
  assert.equal(await opened.text(), 'the file as the human sees it');
  assert.equal((await ask(tablet.holds, 'GET', `${pc.id}/pictures/device`)).status, 204, 'a picture is taken once');
  assert.equal((await ask(pc.holds, 'PUT', `${pc.id}/pictures/device`, sealed)).status, 409, 'one picture goes each way');
  await assert.rejects(atDevice.open(TO_VIEW, sealed), 'what is sealed one way does not open as the other');

  const written = new Blob(['with what they wrote'], { type: 'image/jpeg' });
  assert.equal((await ask(pc.holds, 'PUT', `${pc.id}/pictures/view`, await atDevice.seal(TO_VIEW, written))).status, 403, 'the view, as the device');
  assert.equal((await ask(tablet.holds, 'PUT', `${pc.id}/pictures/view`, await atDevice.seal(TO_VIEW, written))).status, 204);
  const back = await atView.open(TO_VIEW, await (await ask(pc.holds, 'GET', `${pc.id}/pictures/view`)).arrayBuffer());
  assert.equal(back.type, 'image/jpeg');
  assert.equal(await back.text(), 'with what they wrote');
});

test('a token is good until the view has said two more, and no pairing is made over one of another view', async () => {
  const pc = await view();
  const [next, last] = [secret(16), secret(16)];
  assert.equal((await ask(pc.holds, 'PUT', pc.id, { token: await digest(next) })).status, 204);
  assert.equal((await ask(pc.holds, 'PUT', pc.id, { token: await digest(last) })).status, 204);
  const tablet = { holds: secret(16), keys: await keyPair() };
  const joining = { key: tablet.keys.publicKey, proof: await proof(pc.auth, tablet.keys.publicKey) };
  assert.equal((await ask(tablet.holds, 'POST', `${pc.id}/device`, { ...joining, token: pc.token })).status, 410, 'the token of two before');
  assert.equal((await ask(secret(16), 'PUT', pc.id, { token: await digest(secret(16)) })).status, 403, 'another view');
  // The token of just before: the device read it as the view said the next.
  assert.equal((await ask(tablet.holds, 'POST', `${pc.id}/device`, { ...joining, token: next })).status, 204);
  assert.equal((await ask(secret(16), 'POST', `${pc.id}/device`, { ...joining, token: last })).status, 409, 'a token once a device has joined');
  assert.equal((await ask(pc.holds, 'PUT', pc.id, { token: await digest(secret(16)) })).status, 409, 'a token after a device joined');
  // The device that joined is still the one the view finds.
  assert.equal((await ask(pc.holds, 'GET', `${pc.id}/device`)).status, 200);
  // Pictures go to the device and to the view, and nowhere else.
  assert.equal((await ask(tablet.holds, 'PUT', `${pc.id}/pictures/constructor`, new Blob(['x']))).status, 404, 'a way that is none');
});

test('the view ends a pairing, and the device that asks after it finds none', async () => {
  const pc = await view();
  const tablet = { holds: secret(16), keys: await keyPair() };
  assert.equal((await ask(tablet.holds, 'POST', `${pc.id}/device`, { token: pc.token, key: tablet.keys.publicKey, proof: await proof(pc.auth, tablet.keys.publicKey) })).status, 204);
  const seals = await sealing(pc.keys.privateKey, tablet.keys.publicKey, pc.id);
  assert.equal((await ask(pc.holds, 'PUT', `${pc.id}/pictures/device`, await seals.seal(TO_DEVICE, new Blob(['a part of the file'], { type: 'image/png' })))).status, 204);
  assert.equal((await ask(tablet.holds, 'DELETE', pc.id)).status, 403, 'the device');
  assert.equal((await ask(pc.holds, 'DELETE', pc.id)).status, 204);
  assert.equal((await ask(tablet.holds, 'GET', `${pc.id}/pictures/device`)).status, 404);
});

test('a page of any origin may ask, and nobody is let in without a secret', async () => {
  const asked = await fetch(`${url.origin}/review/pairings/${secret(16)}`, { method: 'OPTIONS', headers: { origin: 'http://127.0.0.1:9', 'access-control-request-method': 'PUT' } });
  assert.equal(asked.headers.get('access-control-allow-origin'), '*');
  assert.match(asked.headers.get('access-control-allow-headers'), /authorization/);
  assert.equal((await fetch(`${url.origin}/review/pairings/${secret(16)}/device`)).status, 401);
  assert.equal((await ask(secret(16), 'GET', `${secret(16)}/device`)).status, 404);
});
