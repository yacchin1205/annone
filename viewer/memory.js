export function memory({ kept = [], changed = () => {} } = {}) {
  let comments = kept.slice();
  const find = (id) => {
    const comment = comments.find((c) => c.id === id);
    if (!comment) throw new Error('no such comment');
    return comment;
  };
  return {
    comments: () => comments.slice(),
    async reviews(method, body) {
      switch (method) {
        case 'GET':
          break;
        case 'POST':
          comments.push({ id: crypto.randomUUID(), at: new Date().toISOString(), anchor: body.anchor, body: body.body });
          break;
        case 'PATCH': {
          const { id, ...patch } = body;
          Object.assign(find(id), patch);
          break;
        }
        case 'DELETE':
          find(body.id);
          comments = comments.filter((c) => c.id !== body.id);
          break;
        default:
          throw new Error('unknown method ' + method);
      }
      if (method !== 'GET') changed(comments.slice());
      return { comments: comments.slice() };
    },
  };
}
