// Builds the Viewer as one file, with what it depends on inside, for an
// application that uses it without a bundler.
import { build } from 'esbuild';

await build({ entryPoints: ['index.js'], bundle: true, format: 'esm', minify: true, outfile: 'dist/annone.js' });
