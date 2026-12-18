import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const stationsRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const stationDirs = ['school', 'fitness', 'money', 'settings', 'knowledge'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      return entry === '__tests__' ? [] : sourceFiles(full);
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) return [];
    return [full];
  });
}

describe('P6b stations have no fixture-data imports', () => {
  it('allows only Settings data/harnesses and no other web/src/data import', () => {
    const violations: string[] = [];
    for (const station of stationDirs) {
      for (const file of sourceFiles(join(stationsRoot, station))) {
        const source = readFileSync(file, 'utf8');
        const dataImport = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]*\/data\/[^'"]*)['"]/g;
        for (const match of source.matchAll(dataImport)) {
          const spec = match[1]!;
          const allowed = station === 'settings' && spec.endsWith('/data/harnesses');
          if (!allowed) violations.push(`${relative(stationsRoot, file)} -> ${spec}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
