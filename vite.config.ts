import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Fills the hand-written service worker with the built files and a version derived from them. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const template = readFileSync('src/sw.js', 'utf8');
      const hash = createHash('sha256').update(template);
      for (const file of Object.values(bundle)) {
        hash.update(file.type === 'chunk' ? file.code : file.source);
      }
      const publicFiles = readdirSync('public').filter((file) => !file.startsWith('.'));
      for (const file of publicFiles) hash.update(readFileSync(`public/${file}`));
      const urls = [...Object.keys(bundle), ...publicFiles].map((file) => `/${file}`);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace("-__VERSION__'", `-${hash.digest('hex').slice(0, 10)}'`)
          .replace('= __PRECACHE__;', `= ${JSON.stringify(urls)};`),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: {
    port: 5190,
    strictPort: true,
    // Object form on purpose: the string shorthand rewrites Host, which the Worker checks.
    proxy: { '/api': { target: 'http://127.0.0.1:8792', changeOrigin: false } },
  },
  preview: { port: 5191, strictPort: true },
});
