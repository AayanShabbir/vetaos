import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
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

/**
 * Makes the build work below a sub-path such as /vetaos/. At / it changes nothing.
 * Vite itself gives the base to href and src in index.html. It does not look into the import map, nor into
 * strings such as '/assets/a.webp' in the source, so those two are done here. import() of a file in public/
 * needs it for good: check:src wants a plain string there, so publicUrl() cannot be used.
 */
function publicBase(): Plugin {
  let base = '/';
  return {
    name: 'public-base',
    enforce: 'pre',
    // The Pages build reads no .env file, so nothing from one can end up in public.
    config: (_config, { mode }) => (mode === 'pages' ? { envDir: false } : undefined),
    configResolved(config) {
      base = config.base;
    },
    transform(code, id) {
      if (base === '/' || id.includes('/node_modules/') || !/\/src\/.*\.tsx?$/.test(id)) return null;
      let next = code.replace(/(["'`])\/(assets|js|vendor|LICENSES)\//g, `$1${base}$2/`);
      // The notice path in Settings is made of pieces: `/${href.slice(2)}`. publicUrl(`/${...}`) stays as it is.
      if (id.endsWith('/src/settingsMetadata.ts')) next = next.replace(/return `\/\$\{/g, `return \`${base}\${`);
      return next === code ? null : { code: next, map: null };
    },
    transformIndexHtml(html) {
      if (base === '/') return html;
      const next = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, (map) =>
        map.replace(/"\/(?!\/)/g, `"${base}`),
      );
      if (next === html) throw new Error('public-base: no import map with a root path in index.html');
      return next;
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    publicBase(),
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
