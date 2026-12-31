import { fitted } from './fitting.js';
import { digest, keyPair, proof, sealing, secret, TO_DEVICE, TO_VIEW } from './sealing.js';

// How long an address is good for a device to join by, and how often the
// review tool is asked whether something has come.
const ADDRESS_MS = 10000;
const ASK_MS = 2000;

// writing lets the human write by hand on the file, on a device of theirs
// suited to it: it hands a picture of the part of the file to write on,
// which the file's kind makes, to the review tool the application names, sealed
// for the device that joins by the address, and says the address with how
// long it is shown, that a device joined, which it waits for the human to
// accept, when the device has the part to write on, whether it has it and
// has not sent it back, and what comes back. A pairing is for one device
// to write once, on the part there was to write on when the human
// accepted it: what the device sends back ends it.
export function writing({ tool, part, address, joined, handed, out, written, say }) {
  let pairing = null;

  const JOINED = 409;
  const ask = async (holds, method, path, body, expected) => {
    const response = await fetch(`${tool}review/pairings/${path}`, { method, headers: { authorization: `Bearer ${holds}` }, body });
    if (!response.ok && response.status !== expected) throw new Error(`the review tool answered ${response.status}`);
    return response;
  };

  async function pair() {
    const mine = { id: secret(16), holds: secret(16), auth: secret(32), keys: await keyPair(), live: true };
    pairing = mine;
    // A new address every little while, until a device has joined by one:
    // an address seen by another, or kept, is of no use soon after.
    let device = null;
    // The time an address is shown is told by the clock: asking the review
    // tool takes time of its own, and counting the asks would run late.
    for (let until = 0; mine.live && device === null;) {
      if (Date.now() >= until) {
        const token = secret(16);
        // A device may have joined since it was last asked after: the
        // review tool says so, and the device is asked after below.
        const said = await ask(mine.holds, 'PUT', mine.id, JSON.stringify({ token: await digest(token) }), JOINED);
        if (said.ok) {
          address(`${tool}write#v=1&s=${mine.id}&t=${token}&a=${mine.auth}&k=${mine.keys.publicKey}`, ADDRESS_MS);
          until = Date.now() + ADDRESS_MS;
        }
      }
      await new Promise((done) => setTimeout(done, Math.min(ASK_MS, until - Date.now())));
      const answer = await ask(mine.holds, 'GET', `${mine.id}/device`);
      if (answer.status === 200) device = await answer.json();
    }
    if (!mine.live) return;
    // The review tool passes the device's key on: that the key is of the
    // one who read the address is told by what only that one could make.
    if (device.proof !== await proof(mine.auth, device.key)) throw new Error('the device that joined is not one that read the address');
    const seals = await sealing(mine.keys.privateKey, device.key, mine.id);
    // The code may have been read by another than the human, off a screen
    // that is shared: the device has nothing until the human says it is
    // theirs. It is handed the part of the file there is to write on then.
    await joined();
    if (!mine.live) return;
    const shown = await fitted(await part(), true);
    await ask(mine.holds, 'PUT', `${mine.id}/pictures/${TO_DEVICE}`, await seals.seal(TO_DEVICE, shown));
    mine.out = true;
    out(true);
    handed();
    while (mine.live) {
      await new Promise((done) => setTimeout(done, ASK_MS));
      const sealed = await ask(mine.holds, 'GET', `${mine.id}/pictures/${TO_VIEW}`);
      if (sealed.status !== 200) continue;
      const picture = await seals.open(TO_VIEW, await sealed.arrayBuffer());
      stop();
      written(picture);
    }
  }

  const failed = (err) => {
    stop();
    say('Writing by hand on another device stopped: ' + err.message);
  };

  // The pairing ends here and at the review tool, where the device learns
  // of it.
  function stop() {
    if (pairing === null) return;
    const ended = pairing;
    ended.live = false;
    pairing = null;
    if (ended.out) out(false);
    ask(ended.holds, 'DELETE', ended.id).catch((err) => say('The review tool was not told that writing by hand ended: ' + err.message));
  }

  return {
    // A device may join by the address to come.
    start() {
      stop();
      pair().catch(failed);
    },
    stop,
    // Whether a device has the file and has not sent it back.
    writing: () => pairing !== null && pairing.out === true,
  };
}
