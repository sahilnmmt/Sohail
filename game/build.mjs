// Bundles the game into one self-contained file: www/index.html.
// The Android app ships that file as its asset.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const out = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome110'],
  write: false,
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/index.html', 'utf8')
  .replace('<script type="module" src="./main.js"></script>', () => `<script>${js}</script>`);
if (html.includes('src="./main.js"')) throw new Error('script tag not replaced');
mkdirSync('www', { recursive: true });
writeFileSync('www/index.html', html);
console.log(`www/index.html: ${(html.length / 1024).toFixed(0)} KB`);
