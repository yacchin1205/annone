// The comments beside the file. What the human does here is told to the
// application and changes nothing by itself: the comments shown are those
// the application gives.
export function comments({ root, file, renderer, links, text, pdfjs, tell, cleanup }, given, permitted) {
  const content = root.querySelector('.content');
  const list = root.querySelector('.comments .list');
  const status = root.querySelector('.status');
  let comments = given;
  let permission = permitted;
  let selection = null; // the place being commented on
  let resting = null;
  let showSelection = () => {};
  let composer = null;
  let editing = null; // the comment being edited, and its text so far
  let deleting = null;
  let drafted = false;

  function say(message) {
    status.textContent = message;
  }

  function draft() {
    const present = (composer !== null && composer.querySelector('textarea').value.trim() !== '') || editing !== null;
    if (present === drafted) return;
    drafted = present;
    tell('draft', { present });
  }

  function unselect() {
    for (const el of content.querySelectorAll('.mark.sel')) el.remove();
    for (const el of content.querySelectorAll('.sel')) el.classList.remove('sel');
    showSelection = () => {};
  }

  function compose() {
    if (composer === null) {
      composer = document.createElement('form');
      composer.className = 'composer';
      composer.setAttribute('aria-label', 'New comment');
      composer.innerHTML = '<p class="where"></p><textarea aria-label="Your comment" placeholder="Your comment"></textarea><div class="tools"><button type="submit">Save</button><button type="button" class="cancel">Cancel</button></div>';
      list.before(composer);
      composer.addEventListener('submit', (event) => {
        event.preventDefault();
        save();
      });
      composer.querySelector('.cancel').addEventListener('click', clearSelection);
      composer.querySelector('textarea').addEventListener('input', draft);
      composer.querySelector('textarea').addEventListener('keydown', (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') save();
      });
    }
    composer.querySelector('.where').textContent = 'Comment on ' + renderer.where(selection);
    composer.querySelector('textarea').focus();
  }

  function clearSelection() {
    selection = resting;
    if (composer !== null && resting === null) {
      composer.remove();
      composer = null;
    }
    if (composer !== null) composer.querySelector('textarea').value = '';
    unselect();
    render();
    draft();
  }

  function save() {
    const body = composer.querySelector('textarea').value.trim();
    if (!body) return;
    const anchor = selection;
    clearSelection();
    tell('addition', { anchor, body });
  }

  const page = renderer.start({
    root,
    content,
    tools: root.querySelector('header .tools'),
    file,
    links,
    text,
    pdfjs,
    say,
    cleanup,
    point(anchor, show = () => {}) {
      if (!permission.commenting) return;
      unselect();
      selection = anchor;
      showSelection = show;
      show();
      compose();
    },
    // The place a comment is on while none is pointed at.
    rest(anchor) {
      resting = anchor;
      if (!permission.commenting) return;
      selection = anchor;
      compose();
    },
    redraw: render,
  });

  function button(label, act) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.addEventListener('click', act);
    return el;
  }

  function render() {
    list.replaceChildren();
    for (const el of content.querySelectorAll('.has')) el.classList.remove('has');
    for (const mark of content.querySelectorAll('.mark')) mark.remove();
    for (const comment of comments) {
      const item = document.createElement('li');
      if (comment.resolved) item.classList.add('resolved');
      const place = button(renderer.where(comment.anchor) + ' · ' + new Date(comment.time).toLocaleString(), () => reveal(comment.anchor));
      place.className = 'where';
      item.append(place);
      if (comment.fileHash !== file.hash) {
        const stale = document.createElement('span');
        stale.className = 'stale';
        stale.textContent = 'file changed since';
        item.append(stale);
      }
      const tools = document.createElement('div');
      tools.className = 'tools';
      if (editing !== null && editing.id === comment.id) {
        const field = document.createElement('textarea');
        field.setAttribute('aria-label', 'Comment');
        field.value = editing.text;
        field.addEventListener('input', () => { editing.text = field.value; });
        tools.append(button('Save', () => {
          const body = field.value.trim();
          if (!body) return;
          editing = null;
          render();
          draft();
          tell('revision', { id: comment.id, body });
        }), button('Cancel', () => {
          editing = null;
          render();
          draft();
        }));
        item.append(field, tools);
      } else {
        const body = document.createElement('div');
        body.className = 'body';
        body.textContent = comment.body;
        item.append(body);
        if (deleting === comment.id) {
          // The deletion is confirmed in the comment's own place: the frame
          // a page is shown in may not open a dialog.
          tools.append('Delete this comment? ', button('Delete it', () => {
            deleting = null;
            tell('removal', { id: comment.id });
          }), button('Keep it', () => {
            deleting = null;
            render();
          }));
        } else {
          if (permission.resolving) {
            const label = document.createElement('label');
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = comment.resolved;
            check.addEventListener('change', () => tell('resolution', { id: comment.id, resolved: check.checked }));
            label.append(check, ' resolved');
            tools.append(label);
          }
          if (permission.commenting) {
            tools.append(button('Edit', () => {
              editing = { id: comment.id, text: comment.body };
              render();
              draft();
              list.querySelector('textarea').focus();
            }), button('Delete', () => {
              deleting = comment.id;
              render();
            }));
          }
        }
        if (tools.childNodes.length) item.append(tools);
      }
      list.append(item);
      page.mark(comment.anchor, comment.resolved);
    }
    showSelection();
    if (!comments.length && permission.commenting) {
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = renderer.hint();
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

  function permit() {
    root.dataset.copying = String(permission.copying);
    if (permission.commenting) {
      if (selection === null && resting !== null) {
        selection = resting;
        compose();
      }
      return;
    }
    selection = null;
    editing = null;
    deleting = null;
    if (composer !== null) {
      composer.remove();
      composer = null;
    }
    unselect();
  }

  permit();
  render();
  return {
    setComments(next) {
      comments = next;
      if (editing !== null && !comments.some((comment) => comment.id === editing.id)) editing = null;
      render();
      draft();
    },
    setPermission(next) {
      permission = next;
      permit();
      render();
      draft();
    },
  };
}
