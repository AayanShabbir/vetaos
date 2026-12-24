import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function rewriteEarthAssets(req: IncomingMessage, _res: ServerResponse, next: () => void) {
  const raw = req.url ?? '';
  const q = raw.indexOf('?');
  const path = q >= 0 ? raw.slice(0, q) : raw;
  const query = q >= 0 ? raw.slice(q) : '';
  const earth = path.match(/\/assets\/earth\/[^/]+$/);
  if (earth && !path.startsWith('/assets/earth/')) {
    req.url = `${earth[0]}${query}`;
  } else if (/\/js\/earth\.js$/.test(path) && path !== '/js/earth.js') {
    req.url = `/js/earth.js${query}`;
  } else if (/^\/(js|vendor)\/.*\.js$/.test(path) && query.startsWith('?import')) {
    // Vite adds ?import to dynamic imports, then refuses to serve public files that carry it.
    req.url = path;
  }
  next();
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'earth-asset-rewrite',
      configureServer(server) {
        server.middlewares.use(rewriteEarthAssets);
      },
      configurePreviewServer(server) {
        server.middlewares.use(rewriteEarthAssets);
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  css: {
    // Given here so that Vite never looks for a PostCSS config file.
    postcss: {},
    modules: {
      localsConvention: 'camelCaseOnly',
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8474',
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
