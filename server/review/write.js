// The page a human opens on the device they write on: it joins the pairing
// its address names, shows the file as it is seen where the review began,
// takes what the human writes on it by hand, and sends the two back as
// one picture, sealed for the view.
import { getStroke } from 'perfect-freehand';
import { fitted } from 'annone/fitting.js';
import { keyPair, proof, sealing, secret, TO_DEVICE, TO_VIEW } from 'annone/sealing.js';

const ASK_MS = 1500;

const status = document.getElementById('status');
const sheet = document.getElementById('sheet');
const [undo, clear, send, yes, no] = ['undo', 'clear', 'send', 'yes', 'no'].map((id) => document.getElementById(id));
const sure = document.getElementById('sure');
const say = (text) => { status.textContent = text; };

// The address names the pairing and holds what joins it. It is taken out
// of the window's address at once, so that it is not kept with the page.
const { s: id, t: token, a: auth, k: viewKey } = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
history.replaceState(null, '', location.pathname);

const holds = secret(16);
const ask = (method, path, body) => fetch(`/review/pairings/${id}/${path}`, { method, headers: { authorization: `Bearer ${holds}` }, body });

// What the human wrote: strokes, each the places the pen went with how
// hard it was pressed. What was cleared is kept, to be had back.
let strokes = [];
let cleared = [];
// The human writes on one part of the file at a time, until they send it
// or the review ends it.
let writing = false;
let sent = false;
let stroke = null;
let ahead = [];
let shown = null;
const ink = document.createElement('canvas');
const c = ink.getContext('2d');
const LOOK = { size: 4, thinning: 0.6, smoothing: 0.5, streamline: 0.4, simulatePressure: false };
const fill = (points, last) => {
  const outline = getStroke(points, { ...LOOK, last });
  if (!outline.length) return;
  const path = new Path2D();
  path.moveTo(...outline[0]);
  for (const point of outline.slice(1)) path.lineTo(...point);
  path.closePath();
  c.fill(path);
};
// The ink is drawn in the picture's own pixels, whatever size it is seen at.
const draw = () => {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, ink.width, ink.height);
  c.fillStyle = '#d00';
  const scale = ink.width / sheet.clientWidth;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  for (const done of strokes) fill(done, true);
  if (stroke) fill([...stroke, ...ahead], false);
};
const at = (event) => {
  const box = ink.getBoundingClientRect();
  return [event.clientX - box.left, event.clientY - box.top, event.pointerType === 'pen' ? event.pressure : 0.5];
};
// Once a pen has written, a finger moves the page and only the pen writes.
let pen = false;
ink.addEventListener('pointerdown', (event) => {
  if (!writing) return;
  if (event.pointerType === 'pen' && !pen) {
    pen = true;
    sheet.classList.add('pen');
  }
  if (pen && event.pointerType !== 'pen') return;
  ink.setPointerCapture(event.pointerId);
  stroke = [at(event)];
  draw();
});
ink.addEventListener('pointermove', (event) => {
  if (!stroke) return;
  const events = event.getCoalescedEvents ? event.getCoalescedEvents() : [];
  stroke.push(...(events.length ? events : [event]).map(at));
  ahead = event.getPredictedEvents ? event.getPredictedEvents().map(at) : [];
  draw();
});
const lift = () => {
  if (!stroke) return;
  strokes.push(stroke);
  stroke = null;
  ahead = [];
  shownAs();
};
ink.addEventListener('pointerup', lift);
ink.addEventListener('pointercancel', lift);
// A pen's stroke is not for the system to take as its own handwriting
// input, nor to move the page by; a finger moves the page once a pen writes.
ink.addEventListener('touchmove', (event) => {
  if (!pen || Array.from(event.changedTouches).some((touch) => touch.touchType === 'stylus')) event.preventDefault();
}, { passive: false });

// What can be done now, with what is written drawn as it is.
function shownAs() {
  draw();
  undo.disabled = !writing || (strokes.length === 0 && cleared.length === 0);
  clear.disabled = !writing || strokes.length === 0;
  send.disabled = !writing || strokes.length === 0;
  sheet.classList.toggle('closed', !writing);
}
// Undo takes back the last stroke, or the clearing of all of them.
undo.addEventListener('click', () => {
  if (strokes.length) strokes.pop();
  else strokes = cleared.pop();
  shownAs();
});
clear.addEventListener('click', () => {
  cleared.push(strokes);
  strokes = [];
  shownAs();
});

// The file as it is seen in the view, laid out to the width of this screen.
function lay(picture) {
  shown = picture;
  ink.width = picture.naturalWidth;
  ink.height = picture.naturalHeight;
  const width = Math.min(document.querySelector('main').clientWidth - 24, picture.naturalWidth);
  sheet.style.width = width + 'px';
  sheet.style.height = width * picture.naturalHeight / picture.naturalWidth + 'px';
  sheet.replaceChildren(picture, ink);
  strokes = [];
  cleared = [];
  writing = true;
  asking(false);
  shownAs();
  say('Write on it by hand, then send it.');
}
// Sending ends the writing on this part: it is asked about first.
function asking(on) {
  if (on) sure.showModal();
  else sure.close();
}

// What goes back: the file as it was handed, with what was written on it.
function written() {
  const out = Object.assign(document.createElement('canvas'), { width: ink.width, height: ink.height });
  const o = out.getContext('2d');
  o.drawImage(shown, 0, 0, out.width, out.height);
  o.drawImage(ink, 0, 0);
  return fitted(out, false);
}

async function main() {
  if (!id || !token || !auth || !viewKey) throw new Error('this address is not one a review gave');
  const keys = await keyPair();
  const joined = await ask('POST', 'device', JSON.stringify({ token, key: keys.publicKey, proof: await proof(auth, keys.publicKey) }));
  if (joined.status === 409) throw new Error('another device has joined by this code already: a code is for one device. To write on this one, choose writing by hand in the review again and read the new code.');
  if (joined.status === 410 || joined.status === 404) throw new Error('this code is no longer good: a code is good for a little while. Read the code that the review shows now.');
  if (!joined.ok) throw new Error(`joining failed: ${joined.status}`);
  const seals = await sealing(keys.privateKey, viewKey, id);
  say('Joined. Now choose “Send to this device” in the review.');
  send.addEventListener('click', () => {
    asking(true);
  });
  no.addEventListener('click', () => {
    asking(false);
  });
  yes.addEventListener('click', async () => {
    asking(false);
    writing = false;
    shownAs();
    say('Sending…');
    try {
      const answer = await ask('PUT', `pictures/${TO_VIEW}`, await seals.seal(TO_VIEW, await written()));
      if (!answer.ok) throw new Error(`the review tool answered ${answer.status}`);
      sent = true;
      say('Sent: it is with the review now. To write on another part of the file, show it in the review and read the new code there.');
    } catch (err) {
      writing = true;
      shownAs();
      say('Sending failed: ' + err.message);
    }
  });
  // The pairing is for one part of the file, written on once.
  while (!sent) {
    const sealed = await ask('GET', `pictures/${TO_DEVICE}`);
    // The review ends the pairing when the human leaves writing by hand there.
    if (sealed.status === 404 && !sent) {
      writing = false;
      asking(false);
      shownAs();
      say('Writing by hand was ended in the review. To write again, read the code there again.');
      return;
    }
    if (sealed.status === 200) {
      const picture = new Image();
      picture.src = URL.createObjectURL(await seals.open(TO_DEVICE, await sealed.arrayBuffer()));
      await picture.decode();
      lay(picture);
    } else if (!sealed.ok) {
      throw new Error(`the review tool answered ${sealed.status}`);
    }
    await new Promise((done) => setTimeout(done, ASK_MS));
  }
}
main().catch((err) => say(err.message));
