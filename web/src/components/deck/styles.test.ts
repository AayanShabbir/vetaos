import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folders = [import.meta.dirname, join(import.meta.dirname, '../../lab/parts')];
const parts = folders.flatMap((folder) =>
  readdirSync(folder)
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
    .map((file) => ({ file, folder, source: readFileSync(join(folder, file), 'utf8') })),
);

// A class that is not in the CSS module is `undefined` at run time, and nothing else says so.
describe('class names', () => {
  it.each(parts)('$file uses only classes of its CSS module', ({ folder, source }) => {
    const module = /from '\.\/(\w+\.module\.css)'/.exec(source)?.[1];
    const used = [...source.matchAll(/\bstyles\.(\w+)/g)].map((match) => match[1]!);
    const css = module ? readFileSync(join(folder, module), 'utf8') : '';
    const defined = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1]!));
    expect(used.filter((name) => !defined.has(name))).toEqual([]);
  });
});
