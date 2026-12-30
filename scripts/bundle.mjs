import { build } from 'esbuild';

const banner = "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);";
const page = { bundle: true, format: 'iife', minify: true, legalComments: 'eof', define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' } };
await Promise.all([
  build({ entryPoints: ['src/mcp/server.mjs'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist/mcp.mjs', banner: { js: banner } }),
  build({ entryPoints: ['src/playwright.mjs'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist/playwright.mjs' }),
  build({ entryPoints: ['src/playwright-test.mjs'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist/playwright-test.mjs' }),
  build({ ...page, entryPoints: ['src/react/backend.js'], outfile: 'dist/react-backend.js' }),
  build({ ...page, entryPoints: ['src/react/panel.js'], outfile: 'dist/react-panel.js' })
]);
