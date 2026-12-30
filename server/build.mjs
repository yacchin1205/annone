// Builds what the server gives out: the viewer as one HTML page, which is
// what a chat is handed, and PDF.js as files of its own, which the page
// loads only for a PDF.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets/pdfjs/build', { recursive: true });

const script = (await build({ entryPoints: ['app/app.js'], bundle: true, format: 'iife', minify: true, write: false })).outputFiles[0].text;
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
writeFileSync('dist/assets/_headers', '/pdfjs/*\n  Access-Control-Allow-Origin: *\n  X-Content-Type-Options: nosniff\n');
