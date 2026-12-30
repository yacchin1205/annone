import { shown } from './where.js';

export async function start({ renderer, host }) {
  const content = document.getElementById('content');
  const list = document.getElementById('list');
  const status = document.getElementById('status');
  let comments = [];
  let frozen = false;
  let selection = null; // the place being commented on
  let resting = null;
  let showSelection = () => {};

  function say(text) {
    status.textContent = text;
  }

  function unselect() {
    for (const el of content.querySelectorAll('.mark.sel')) el.remove();
    for (const el of content.querySelectorAll('.sel')) el.classList.remove('sel');
    showSelection = () => {};
  }

  const page = renderer.start({
    content,
    host,
    say,
    point(anchor, show = () => {}) {
      if (frozen) return;
      unselect();
      selection = anchor;
      showSelection = show;
      show();
      compose();
    },
    rest(anchor) {
      resting = anchor;
      selection = anchor;
      compose();
    },
    redraw: render,
  });

  async function load() {
    try {
      comments = (await host.reviews('GET')).comments;
      render();
      say('');
    } catch (err) {
      say('comments could not be loaded: ' + err.message);
    }
  }


  function compose() {
    let box = document.getElementById('composer');
    if (!box) {
      box = document.createElement('div');
      box.id = 'composer';
      box.innerHTML = '<div class="where"></div><textarea placeholder="Your comment"></textarea><div class="tools"><button class="save">Save</button><button class="cancel">Cancel</button></div>';
      list.parentNode.insertBefore(box, list);
      box.querySelector('.save').addEventListener('click', save);
      box.querySelector('.cancel').addEventListener('click', clearSelection);
      box.querySelector('textarea').addEventListener('keydown', (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') save();
      });
    }
    box.querySelector('.where').textContent = 'Comment on ' + shown(selection);
    box.querySelector('textarea').focus();
  }

  function clearSelection() {
    selection = resting;
    const box = document.getElementById('composer');
    if (box && resting === null) box.remove();
    if (box && resting !== null) box.querySelector('textarea').value = '';
    unselect();
    render();
  }

  async function save() {
    const box = document.getElementById('composer');
    const body = box.querySelector('textarea').value.trim();
    if (!body || !selection) return;
    try {
      await host.reviews('POST', { anchor: selection, body });
      box.querySelector('textarea').value = '';
      clearSelection();
      await load();
    } catch (err) {
      say('saving failed: ' + err.message);
    }
  }


  function render() {
    list.innerHTML = '';
    for (const el of content.querySelectorAll('.has')) el.classList.remove('has');
    for (const mark of content.querySelectorAll('.mark')) mark.remove();
    for (const comment of comments) {
      const resolved = comment.resolved === true;
      const item = document.createElement('li');
      item.className = (resolved ? 'resolved' : '') + (comment.stale === true ? ' stale' : '');
      const whereEl = document.createElement('span');
      whereEl.className = 'where';
      whereEl.textContent = shown(comment.anchor) + ' · ' + new Date(comment.at).toLocaleString();
      whereEl.addEventListener('click', () => reveal(comment.anchor));
      const bodyEl = document.createElement('div');
      bodyEl.className = 'body';
      bodyEl.textContent = comment.body;
      const tools = document.createElement('div');
      tools.className = 'tools';
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = resolved;
      check.addEventListener('change', () => change(comment.id, { resolved: check.checked }));
      label.append(check, ' resolved');
      // The comment is edited, and its deletion confirmed, in its own
      // place: the frame a page is shown in may not open a dialog.
      const edit = document.createElement('button');
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => {
        const field = document.createElement('textarea');
        field.value = comment.body;
        const keep = document.createElement('button');
        keep.textContent = 'Save';
        keep.addEventListener('click', () => {
          if (field.value.trim()) change(comment.id, { body: field.value.trim() });
        });
        const cancel = document.createElement('button');
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', render);
        bodyEl.replaceWith(field);
        tools.replaceChildren(keep, cancel);
        field.focus();
      });
      const del = document.createElement('button');
      del.textContent = 'Delete';
      del.addEventListener('click', () => {
        const yes = document.createElement('button');
        yes.textContent = 'Delete it';
        yes.addEventListener('click', () => change(comment.id, null));
        const no = document.createElement('button');
        no.textContent = 'Keep it';
        no.addEventListener('click', render);
        tools.replaceChildren('Delete this comment? ', yes, no);
      });
      if (host.resolve === true) tools.append(label);
      tools.append(edit, del);
      if (frozen) item.append(whereEl, bodyEl);
      else item.append(whereEl, bodyEl, tools);
      list.append(item);
      page.mark(comment.anchor, resolved);
    }
    showSelection();
    if (!comments.length && !frozen) {
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = renderer.hint;
      list.append(hint);
    }
  }

  function reveal(anchor) {
    for (const el of content.querySelectorAll('.focus')) el.classList.remove('focus');
    const target = page.reveal(anchor);
    if (!target) return;
    target.classList.add('focus');
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  async function change(id, patch) {
    try {
      await host.reviews(patch ? 'PATCH' : 'DELETE', { id, ...patch });
      await load();
    } catch (err) {
      say('the change failed: ' + err.message);
    }
  }

  function writing() {
    const composing = document.querySelector('#composer textarea');
    return (composing !== null && composing.value.trim() !== '') || list.querySelector('textarea') !== null;
  }

  function freeze() {
    frozen = true;
    selection = null;
    const box = document.getElementById('composer');
    if (box) box.remove();
    unselect();
    render();
  }

  await load();
  return { reload: load, freeze, writing };
}
