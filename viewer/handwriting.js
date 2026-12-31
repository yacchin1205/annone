import qrcode from 'qrcode-generator';
import { element } from './element.js';
import { writing } from './writing.js';

// An address as a code a device's camera reads.
function code(address) {
  const qr = qrcode(0, 'M');
  qr.addData(address);
  qr.make();
  const cells = qr.getModuleCount();
  const cell = 4;
  const edge = 4 * cell;
  const canvas = element('canvas', { width: cells * cell + 2 * edge, height: cells * cell + 2 * edge, role: 'img', 'aria-label': 'The code for the device to read' });
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#000';
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      if (qr.isDark(row, column)) c.fillRect(edge + column * cell, edge + row * cell, cell, cell);
    }
  }
  return canvas;
}

// A picture the application holds, drawn here. It is not shown as an image
// of an address made for it: a page's policy may let no such image load,
// as a chat's does not.
function drawn(picture, label) {
  const canvas = element('canvas', { role: 'img', 'aria-label': label });
  createImageBitmap(picture).then((bitmap) => {
    Object.assign(canvas, { width: bitmap.width, height: bitmap.height });
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
  });
  return canvas;
}

// Writing by hand, beside the file in the comments' place while the human
// has chosen it among the tools. What was written is the application's,
// as the comments are: the human's writing and removing are told to it,
// and what is listed is what it gives.
export function handwriting({ file, tools, comments, content, part, tool, tell, say }, given, permitted) {
  let handwritings = given;
  let permission = permitted;
  const button = element('button', { type: 'button', class: 'hand', 'aria-pressed': 'false' });
  const joining = element('div', { class: 'joining' });
  const list = element('ol', { class: 'written' });
  const pane = element('aside', { class: 'hand', 'aria-label': 'Writing by hand', hidden: '' }, element('h2', {}, 'Writing by hand'), joining, list);
  comments.after(pane);

  const text = (...lines) => lines.map((line) => element('p', {}, line));
  const link = (address) => element('a', { href: address, target: '_blank', rel: 'noopener noreferrer' }, 'Or open the page to write on in this browser');
  const act = (label, does) => {
    const made = element('button', { type: 'button' }, label);
    made.addEventListener('click', does);
    return made;
  };
  // What the pane says of joining, and the clock of the code shown in it,
  // which stops when the pane says something else.
  let clock;
  function joins(...nodes) {
    clearInterval(clock);
    joining.replaceChildren(...nodes);
  }
  function coded(address, ms) {
    const left = element('p', { class: 'left' });
    const until = Date.now() + ms;
    // The next code is asked of the review tool when the time is up, and
    // is here a moment after.
    const tick = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      left.textContent = seconds > 0 ? `Expires in ${seconds} s` : 'Making a new code…';
    };
    joins(...text('Show the part of the file to write on, and read this code with the device you want to write on.'), code(address), left, link(address));
    tick();
    clock = setInterval(tick, 250);
  }
  const hands = writing({
    tool,
    content,
    part,
    say,
    address: coded,
    // Cancelling makes a new code: the device that read this one is left.
    joined: () => new Promise((accepted) => joins(
      ...text('A device has read the code. If it is yours, show the part of the file to write on and send it.'),
      // The pane stays as it is until the picture is made: what it says
      // next is of another height, and the file beside it would be laid
      // out anew before it was pictured as the human saw it.
      act('Send to this device', (event) => {
        event.target.disabled = true;
        accepted();
      }),
      act('Cancel', () => hands.start()),
    )),
    out: (present) => tell('unsavedHandwritingChanged', { present }),
    handed: () => joins(...text('Your device has the part of the file to write on. Write on it by hand and send it: it comes back here.')),
    // What was written is here, and the next code with it: the human
    // writes on another part by reading that.
    written: (picture) => {
      tell('handwritingAdded', { picture });
      hands.start();
    },
  });

  // Writing by hand is a mode the human is in or not: out of it, no device
  // is paired.
  const chosen = () => button.getAttribute('aria-pressed') === 'true';
  function choose(on) {
    button.setAttribute('aria-pressed', String(on));
    pane.hidden = !on;
    comments.hidden = on;
    if (on) {
      joins(...text('Preparing…'));
      hands.start();
    } else {
      hands.stop();
      joins();
    }
  }
  // Leaving it while a device is writing ends that writing, and what is
  // written there is lost: that is asked about here, where it is caused,
  // and in the pane itself, since a frame a page is shown in may open no
  // dialog.
  button.addEventListener('click', () => {
    if (!chosen()) return choose(true);
    if (!hands.writing()) return choose(false);
    const before = Array.from(joining.childNodes);
    joining.replaceChildren(
      ...text('Your device has not sent back what you write on it. Leaving writing by hand ends it there, and what is written there is lost.'),
      act('End writing by hand', () => choose(false)),
      act('Cancel', () => joining.replaceChildren(...before)),
    );
  });

  function render() {
    button.textContent = handwritings.length ? `Write by hand (${handwritings.length})` : 'Write by hand';
    list.replaceChildren(...handwritings.map(({ id, time, fileHash, picture }, i) => {
      const item = element('li', {}, drawn(picture, `Written by hand, ${i + 1}`), element('span', { class: 'when' }, new Date(time).toLocaleString()));
      if (fileHash !== file.hash) item.append(element('span', { class: 'stale' }, 'file changed since'));
      if (permission.handwriting) {
        const remove = element('button', { type: 'button' }, 'Remove');
        remove.addEventListener('click', () => tell('handwritingRemoved', { id }));
        item.append(remove);
      }
      return item;
    }));
  }

  function permit() {
    if (permission.handwriting) {
      if (tool === undefined) throw new Error('Viewer.reviewTool does not say where the review tool is');
      tools.prepend(button);
      return;
    }
    if (chosen()) choose(false);
    button.remove();
  }

  permit();
  render();
  return {
    setHandwritings(next) {
      handwritings = next;
      render();
    },
    setPermission(next) {
      permission = next;
      permit();
      render();
    },
    stop: hands.stop,
  };
}
