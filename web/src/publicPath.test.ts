// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import config from '../vite.config';
import { publicUrl, refuseApiCalls, routerBase, SAMPLE_ONLY } from './publicPath';

type Hook = (this: unknown, ...args: unknown[]) => unknown;

function plugin(base: string): Record<string, Hook> {
  const found = (config.plugins as unknown[])
    .flat()
    .find((item) => (item as { name?: string } | null)?.name === 'public-base') as Record<string, Hook>;
  found.configResolved!.call({}, { base });
  return found;
}

const transform = (base: string, code: string, id = '/repo/web/src/data/a.ts') =>
  plugin(base).transform!.call({}, code, id) as { code: string } | null;

describe('publicUrl', () => {
  it('leaves every path as it is when the app is served at /', () => {
    for (const path of ['/assets/a.webp', '/vendor/three.module.min.js', '/LICENSES/THIRD_PARTY.md']) {
      expect(publicUrl(path, '/')).toBe(path);
      expect(publicUrl(path)).toBe(path);
    }
  });

  it('puts the base in front once', () => {
    expect(publicUrl('/assets/a.webp', '/vetaos/')).toBe('/vetaos/assets/a.webp');
    expect(publicUrl('assets/a.webp', '/vetaos')).toBe('/vetaos/assets/a.webp');
    expect(publicUrl('./assets/a.webp', '/vetaos/')).toBe('/vetaos/assets/a.webp');
    expect(publicUrl(publicUrl('/assets/a.webp', '/vetaos/'), '/vetaos/')).toBe('/vetaos/assets/a.webp');
    expect(publicUrl('/vetaos-old/a.webp', '/vetaos/')).toBe('/vetaos/vetaos-old/a.webp');
  });

  it('does not touch full addresses', () => {
    for (const url of ['data:image/png;base64,AA', 'blob:abc', '//127.0.0.1/a', 'http://127.0.0.1/a']) {
      expect(publicUrl(url, '/vetaos/')).toBe(url);
    }
  });
});

describe('routerBase', () => {
  it('has no last slash, except at the root', () => {
    expect(routerBase('/')).toBe('/');
    expect(routerBase('/vetaos/')).toBe('/vetaos');
    expect(routerBase()).toBe('/');
  });
});

describe('refuseApiCalls', () => {
  it('answers /api with 503 and sends nothing, and passes the rest on', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('ok'));
    const target = {
      fetch: send as typeof fetch,
      location: { href: 'http://localhost/vetaos/engine/fleet', origin: 'http://localhost' } as Location,
    };
    refuseApiCalls(target);
    for (const input of ['/api/savant/snapshot', new URL('http://localhost/api'), new Request('http://localhost/api/x')]) {
      expect((await target.fetch(input)).status).toBe(503);
    }
    expect(send).not.toHaveBeenCalled();
    await target.fetch('/vetaos/assets/a.webp');
    await target.fetch('/apiary');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('is off outside the Pages build', () => {
    expect(SAMPLE_ONLY).toBe(false);
  });
});

describe('public-base build step', () => {
  const html = '<script type="importmap">{"imports":{"three":"/vendor/three.module.min.js"}}</script><a href="/x">';

  it('changes nothing at /', () => {
    expect(transform('/', "const A = '/assets/a.webp';")).toBeNull();
    expect(plugin('/').transformIndexHtml!.call({}, html)).toBe(html);
  });

  it('gives asset literals in web/src the base, and nothing else', () => {
    const code = "a('/assets/a.webp'); b(\"/vendor/t.js\"); c(`/js/e.js`); d('/engine/map'); e('./assets/x'); f('/api/x');";
    expect(transform('/vetaos/', code)?.code).toBe(
      "a('/vetaos/assets/a.webp'); b(\"/vetaos/vendor/t.js\"); c(`/vetaos/js/e.js`); d('/engine/map'); e('./assets/x'); f('/api/x');",
    );
    expect(transform('/vetaos/', code, '/repo/web/node_modules/p/src/a.ts')).toBeNull();
    expect(transform('/vetaos/', code, '/repo/web/scripts/a.ts')).toBeNull();
  });

  it('gives the notice link in Settings the base, before and after it uses publicUrl', () => {
    const id = fileURLToPath(new URL('./settingsMetadata.ts', import.meta.url));
    const source = readFileSync(id, 'utf8');
    expect(source).toMatch(/return (?:publicUrl\()?`\/\$\{href/);
    const code = transform('/vetaos/', source, id)?.code ?? source;
    expect(code).toMatch(/return (?:`\/vetaos\/|publicUrl\(`\/)\$\{href/);
    const wired = 'return publicUrl(`/${href.slice(2)}`);';
    expect(transform('/vetaos/', wired, id)).toBeNull();
    expect(transform('/vetaos/', 'return `/${href.slice(2)}`;')).toBeNull();
  });

  it('gives the import map the base and leaves the rest of the page to Vite', () => {
    expect(plugin('/vetaos/').transformIndexHtml!.call({}, html)).toBe(
      html.replace('"/vendor/', '"/vetaos/vendor/'),
    );
    expect(() => plugin('/vetaos/').transformIndexHtml!.call({}, '<p>')).toThrow(/import map/);
  });
});
