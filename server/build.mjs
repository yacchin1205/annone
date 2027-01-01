// Builds what the server gives out: the viewer as one HTML page, which is
// what a chat is handed, and PDF.js as files of its own, which the page
// loads only for a PDF.
import { build } from 'esbuild';
import markdownit from 'markdown-it';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVER } from './address.js';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets/pdfjs/build', { recursive: true });

// The Viewer names its part that draws a 3D model beside itself, and in
// this page the Viewer is in the page: beside it is nowhere. So the page
// names that part where the Server gives it out.
const atServer = {
  name: 'the-model-at-the-server',
  setup: (to) => to.onResolve({ filter: /\/model\/drawing\.js$/ }, () => ({ path: SERVER + '/model.js', external: true })),
};
const script = (await build({ entryPoints: ['app/app.js'], bundle: true, format: 'iife', minify: true, write: false, plugins: [atServer] })).outputFiles[0].text;
const style = readFileSync(fileURLToPath(import.meta.resolve('annone/viewer.css')), 'utf8') + readFileSync('app/app.css', 'utf8');
writeFileSync('dist/app.html', `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>${style}</style>
</head>
<body>
<script>${script.replaceAll('</script', '<\\/script')}</script>
</body>
</html>
`);

// PDF.js as isotty's viewer has it: the library and its worker, the
// character maps and the standard fonts for a PDF that does not embed its
// fonts, and the decoders' script versions with their licences.
// The PDF.js the Viewer depends on, found from where the Viewer is.
const pdfjs = dirname(createRequire(import.meta.resolve('annone')).resolve('pdfjs-dist/package.json')) + '/';
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(pdfjs + 'build/' + file, 'dist/assets/pdfjs/build/' + file);
cpSync(pdfjs + 'cmaps', 'dist/assets/pdfjs/cmaps', { recursive: true });
cpSync(pdfjs + 'standard_fonts', 'dist/assets/pdfjs/standard_fonts', { recursive: true });
mkdirSync('dist/assets/pdfjs/wasm');
for (const file of readdirSync(pdfjs + 'wasm')) {
  if (file.startsWith('LICENSE') || file.endsWith('_nowasm_fallback.js')) cpSync(pdfjs + 'wasm/' + file, 'dist/assets/pdfjs/wasm/' + file);
}
cpSync(pdfjs + 'LICENSE', 'dist/assets/pdfjs/LICENSE');
// The page is in a frame of another origin, which a script is loaded
// into only when the server says any origin may.
cpSync(dirname(createRequire(import.meta.resolve('annone')).resolve('annone/dist/model.js')) + '/model.js', 'dist/assets/model.js');
writeFileSync('dist/assets/_headers', ['/pdfjs/*', '/model.js'].map((path) => `${path}\n  Access-Control-Allow-Origin: *\n  X-Content-Type-Options: nosniff\n`).join(''));

// The page a human writes by hand on, which a device opens by itself.
const write = (await build({ entryPoints: ['review/write.js'], bundle: true, format: 'esm', minify: true, write: false })).outputFiles[0].text;
writeFileSync('dist/assets/write.html', `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>annone: write by hand</title>
<style>${readFileSync('review/write.css', 'utf8')}</style>
</head>
<body>
<header><span id="status" role="status">Joining the review…</span><span id="tools"><button type="button" id="undo" disabled>Undo</button><button type="button" id="clear" disabled>Clear</button><button type="button" id="send" disabled>Send</button></span></header>
<dialog id="sure" aria-labelledby="asked"><p id="asked">Send it to the review? After that it cannot be changed here.</p><div><button type="button" id="no">Keep writing</button><button type="button" id="yes">Send it</button></div></dialog>
<main><div id="sheet"></div></main>
<script type="module">${write.replaceAll('</script', '<\\/script')}</script>
</body>
</html>
`);

// The service's own pages, for a human who follows the view's link to it:
// what annone is and how it is added to a chat, and the privacy policy,
// each as the repository has it.
const page = (title, body, lang = 'en') => `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${readFileSync('pages.css', 'utf8')}</style>
</head>
<body>
<main>
${body}</main>
</body>
</html>
`;
// The front page is the README's part for those who use annone in a chat,
// up to where it turns to developers, in each language the README is in.
// What the README names beside itself is named here where the service
// has it; a name this does not know stops the build, since it would lead
// nowhere on the page.
const REPOSITORY = 'https://github.com/yacchin1205/annone/blob/main/';
const HERE = { 'README.md': '/', 'README.ja.md': '/ja', 'README.md#for-developers': REPOSITORY + 'server/README.md#for-developers', '../PRIVACY.md': '/privacy', 'demo.jpg': '/demo.jpg' };
function front(readme, developers) {
  const source = readFileSync(readme, 'utf8');
  const at = source.indexOf(`\n## ${developers}\n`);
  if (at < 0) throw new Error(`${readme} has no section "${developers}" to end the front page at`);
  // The README is the repository's own, and sets the size of a picture in
  // HTML, which Markdown has no way to say.
  const md = markdownit({ html: true });
  const here = (name) => {
    if (/^[a-z]+:/.test(name)) return name;
    if (!(name in HERE)) throw new Error(`${readme} names ${name}, which the front page has no address for`);
    return HERE[name];
  };
  const placed = (tokens) => {
    for (const token of tokens) {
      for (const attr of token.attrs ?? []) {
        if (attr[0] === 'href' || attr[0] === 'src') attr[1] = here(attr[1]);
      }
      if (token.type === 'html_inline' || token.type === 'html_block') {
        token.content = token.content.replace(/\b(href|src)="([^"]*)"/g, (_, attr, name) => `${attr}="${here(name)}"`);
      }
      if (token.children) placed(token.children);
    }
    return tokens;
  };
  return md.renderer.render(placed(md.parse(source.slice(0, at), {})), md.options, {});
}
cpSync('demo.jpg', 'dist/assets/demo.jpg');
writeFileSync('dist/assets/index.html', page('annone', front('README.md', 'For developers')));
writeFileSync('dist/assets/ja.html', page('annone', front('README.ja.md', '開発者向け'), 'ja'));
writeFileSync('dist/assets/privacy.html', page('annone Privacy Policy', markdownit().render(readFileSync('../PRIVACY.md', 'utf8'))));
