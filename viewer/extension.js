// A file's extension: lower case, with its dot, or '' for a name that has
// none.
export function extension(name) {
  const at = name.lastIndexOf('.');
  return at < 0 || name.lastIndexOf('/') > at ? '' : name.slice(at).toLowerCase();
}
