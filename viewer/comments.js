import { element } from './element.js';

// The comments beside the file. What the human does here is told to the
// application and changes nothing by itself: the comments shown are those
// the application gives.
export function comments({ root, list, status, file, renderer, tell }, given, permitted) {
  let comments = given;
  let permission = permitted;
  let page = null; // the file as the renderer put it on the page
  let selection = null; // the place being commented on
  let resting = null;
  let hideSelection = () => {};
  let unmark = [];
  let focused = null;
  let composer = null;
  let editing = null; // the comment being edited, and its text so far
  let deleting = null;
  let drafted = false;

  function say(message) {
    status.textContent = message;
  }

  function draft() {
    const present = (composer !== null && composer.field.value.trim() !== '') || editing !== null;
    if (present === drafted) return;
    drafted = present;
    tell('unsavedCommentChanged', { present });
  }

  function unselect() {
    hideSelection();
    hideSelection = () => {};
  }

  function compose() {
    if (composer === null) {
      const where = element('p', { class: 'where' });
      const field = element('textarea', { 'aria-label': 'Your comment', placeholder: 'Your comment' });
      const cancel = element('button', { type: 'button', class: 'cancel' }, 'Cancel');
      const form = element('form', { class: 'composer', 'aria-label': 'New comment' }, where, field, element('div', { class: 'tools' }, element('button', { type: 'submit' }, 'Save'), cancel));
      composer = { form, where, field };
      list.before(form);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        save();
      });
      cancel.addEventListener('click', clearSelection);
      field.addEventListener('input', draft);
      field.addEventListener('keydown', (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') save();
      });
    }
    composer.where.textContent = 'Comment on ' + renderer.where(selection);
    composer.field.focus();
  }

  function uncompose() {
    composer.form.remove();
    composer = null;
  }

  function clearSelection() {
    selection = resting;
    if (composer !== null && resting === null) uncompose();
    if (composer !== null) composer.field.value = '';
    unselect();
    render();
    draft();
  }

  function save() {
    const body = composer.field.value.trim();
    if (!body) return;
    const anchor = selection;
    clearSelection();
    tell('commentAdded', { anchor, body });
  }

  function button(label, act) {
    const el = element('button', { type: 'button' }, label);
    el.addEventListener('click', act);
    return el;
  }

  function render() {
    list.replaceChildren();
    for (const undo of unmark) undo();
    unmark = [];
    let editField = null;
    for (const comment of comments) {
      const item = element('li');
      if (comment.resolved) item.classList.add('resolved');
      const place = button(renderer.where(comment.anchor) + ' · ' + new Date(comment.time).toLocaleString(), () => reveal(comment.anchor));
      place.className = 'where';
      item.append(place);
      if (comment.fileHash !== file.hash) item.append(element('span', { class: 'stale' }, 'file changed since'));
      const tools = element('div', { class: 'tools' });
      if (editing !== null && editing.id === comment.id) {
        const field = element('textarea', { 'aria-label': 'Comment' });
        editField = field;
        field.value = editing.text;
        field.addEventListener('input', () => { editing.text = field.value; });
        tools.append(button('Save', () => {
          const body = field.value.trim();
          if (!body) return;
          editing = null;
          render();
          draft();
          tell('commentRevised', { id: comment.id, body });
        }), button('Cancel', () => {
          editing = null;
          render();
          draft();
        }));
        item.append(field, tools);
      } else {
        item.append(element('div', { class: 'body' }, comment.body));
        if (deleting === comment.id) {
          // The deletion is confirmed in the comment's own place: the frame
          // a page is shown in may not open a dialog.
          tools.append('Delete this comment? ', button('Delete it', () => {
            deleting = null;
            tell('commentRemoved', { id: comment.id });
          }), button('Keep it', () => {
            deleting = null;
            render();
          }));
        } else {
          if (permission.resolving) {
            const check = element('input', { type: 'checkbox' });
            check.checked = comment.resolved;
            check.addEventListener('change', () => tell('commentResolved', { id: comment.id, resolved: check.checked }));
            tools.append(element('label', {}, check, ' resolved'));
          }
          if (permission.commenting) {
            tools.append(button('Edit', () => {
              editing = { id: comment.id, text: comment.body };
              render().focus();
              draft();
            }), button('Delete', () => {
              deleting = comment.id;
              render();
            }));
          }
        }
        if (tools.childNodes.length) item.append(tools);
      }
      list.append(item);
      unmark.push(page.mark(comment.anchor, comment.resolved));
    }
    if (!comments.length && permission.commenting) list.append(element('p', { class: 'hint' }, renderer.hint()));
    // The field of the comment being edited, where there is one.
    return editField;
  }

  function reveal(anchor) {
    if (focused) focused.classList.remove('focus');
    focused = page.reveal(anchor);
    if (!focused) return;
    focused.classList.add('focus');
    focused.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    if (composer !== null) uncompose();
    unselect();
  }

  return {
    // What the renderer is given to let the human point at a place. show
    // shows the place as pointed at and gives what takes that back.
    pointing: {
      say,
      point(anchor, show = () => () => {}) {
        if (!permission.commenting) return;
        unselect();
        selection = anchor;
        hideSelection = show();
        compose();
      },
      // The place a comment is on while none is pointed at.
      rest(anchor) {
        resting = anchor;
        if (!permission.commenting) return;
        selection = anchor;
        compose();
      },
      // For a renderer whose places come after it has returned.
      redraw() {
        if (page !== null) render();
      },
    },
    start(shown) {
      page = shown;
      permit();
      render();
    },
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
