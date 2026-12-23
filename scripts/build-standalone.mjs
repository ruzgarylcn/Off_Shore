import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');
const indexTemplatePath = path.join(rootDir, 'index.html');

if (!fs.existsSync(indexTemplatePath)) {
  throw new Error('Missing index.html at project root.');
}
if (!fs.existsSync(assetsDir)) {
  throw new Error('Missing dist/assets/. Run `vite build` first.');
}

// 1. Collect Vite-compiled CSS (Tailwind v4 + custom theme tokens)
const cssFiles = fs
  .readdirSync(assetsDir)
  .filter((name) => name.endsWith('.css'))
  .sort();
const cssBundle = cssFiles
  .map((name) => fs.readFileSync(path.join(assetsDir, name), 'utf8'))
  .join('\n')
  .replace(/<\/style/gi, '<\\/style');

// 2. Bundle client entry as a classic production IIFE script (works directly on file:// with zero CORS module errors)
const ignoreCssPlugin = {
  name: 'ignore-css-for-standalone',
  setup(b) {
    b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
  },
};

const result = await build({
  entryPoints: [path.join(rootDir, 'src/main.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  write: false,
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  plugins: [ignoreCssPlugin],
});

const jsBundle = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

// 3. Inject CSS and JS directly into index.html template using function replacers so '$' is never interpreted
let html = fs.readFileSync(indexTemplatePath, 'utf8');

// Remove dev module script tag
html = html.replace(/<script\s+type="module"\s+src="\/src\/main\.tsx"\s*><\/script>\s*/i, '');

// Replace dev-server fallback hint with clean standalone loading notice
html = html.replace(
  /double-click <code>WAKESAR\.html<\/code> instead \(it runs offline with zero commands\), or start the dev server with <code>npm install &amp;&amp; npm run dev<\/code>\./i,
  'try opening this file in a modern browser (Chrome, Edge, Firefox, or Safari) with JavaScript enabled.'
);

// Inject compiled CSS into <head>
html = html.replace('</head>', () => `  <style>\n${cssBundle}\n  </style>\n  </head>`);

// Inject standalone classic script before </body>
html = html.replace('</body>', () => `  <script>\n${jsBundle}\n  </script>\n  </body>`);

const standalonePath = path.join(rootDir, 'WAKESAR.html');
const distIndexPath = path.join(distDir, 'index.html');

fs.writeFileSync(standalonePath, html, 'utf8');
fs.writeFileSync(distIndexPath, html, 'utf8');

const sizeKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`[standalone] Wrote WAKESAR.html and dist/index.html (${sizeKb} KB self-contained)`);
