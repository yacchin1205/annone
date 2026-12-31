// Builds the Viewer as one file, with what it depends on inside, for an
// application that uses it without a bundler.
import { build } from 'esbuild';

// What draws a 3D model is not put into annone.js, which it would double
// for every file: it is model.js beside it, and annone.js names it there.
const beside = {
  name: 'the-model-beside-the-viewer',
  setup: (to) => to.onResolve({ filter: /\/model\/drawing\.js$/ }, () => ({ path: './model.js', external: true })),
};
await build({ entryPoints: ['index.js'], bundle: true, format: 'esm', minify: true, outfile: 'dist/annone.js', plugins: [beside] });
await build({ entryPoints: ['model/drawing.js'], bundle: true, format: 'esm', minify: true, outfile: 'dist/model.js' });
