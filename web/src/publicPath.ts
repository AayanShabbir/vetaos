/** The router wants the base without its last slash, so that /vetaos and /vetaos/ both match. */
export function routerBase(base: string = import.meta.env.BASE_URL): string {
  return base.replace(/\/+$/, '') || '/';
}

/**
 * Address of a file in web/public, or of any path below the site root, for the place the app is served from.
 * publicUrl('/assets/a.webp') is /assets/a.webp at / and /vetaos/assets/a.webp on GitHub Pages.
 * A full address (https:, data:, blob:, //host) and a path that already has the base come back unchanged.
 */
export function publicUrl(path: string, base: string = import.meta.env.BASE_URL): string {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path)) return path;
  const root = base.endsWith('/') ? base : `${base}/`;
  if (path.startsWith(root)) return path;
  return root + path.replace(/^(?:\.?\/)+/, '');
}

/** True only in the build made by scripts/pages/build.sh. Vite puts the value in, so other builds drop the code. */
export const SAMPLE_ONLY = import.meta.env.MODE === 'pages';

/**
 * A static site has no bridge behind /api. Without this, a read would leave the sub-path and ask another site
 * on the same host. The app gets the same 503 that the bridge gives when it has no data, and nothing is sent.
 */
export function refuseApiCalls(target: Pick<Window, 'fetch' | 'location'> = window): void {
  const send = target.fetch.bind(target);
  target.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, target.location.href);
    if (url.origin === target.location.origin && /^\/api(?:\/|$)/.test(url.pathname)) {
      const body = JSON.stringify({ status: 'error', error: 'Sample data only: this site has no bridge' });
      return Promise.resolve(new Response(body, { status: 503, headers: { 'Content-Type': 'application/json' } }));
    }
    return send(input, init);
  };
}
