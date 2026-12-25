import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface ReachabilityEdge {
  from: string;
  specifier: string;
}

export interface ReachabilityReport {
  rootDir: string;
  allSrcFiles: string[];
  productionReachable: string[];
  testReachable: string[];
  testOnlyFiles: string[];
  unreachable: string[];
  unresolvedEdges: ReachabilityEdge[];
  nonLiteralImports: ReachabilityEdge[];
  publicRefs: ReachabilityEdge[];
  ok: boolean;
  errors: string[];
}

const TS_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const CSS_EXTS = ['.css'];
const PUBLIC_PREFIXES = ['/js/', '/vendor/', '/assets/', '/LICENSES/', '/styles/'];

// Phase K / D1-D7 innerRadius() utility required by plan line 185 and unit-tested
// by src/tokens/radius.test.ts; allowlisted here until D1 wires it into production.
// src/veta/firstSign.ts waits the same way for its screen, whose look the owner still has to choose.
const ALLOWED_TEST_ONLY = new Set<string>(['src/tokens/radius.ts', 'src/veta/firstSign.ts']);

function isLegitimateTestOnly(relPath: string): boolean {
  return (
    relPath === 'src/test-setup.ts' ||
    relPath.startsWith('src/test/') ||
    /(?:^|\/)__tests__\//.test(relPath) ||
    /\.(?:test|spec)\.[^/]+$/.test(relPath) ||
    ALLOWED_TEST_ONLY.has(relPath)
  );
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function walkFiles(dir: string, baseDir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      out.push(toPosix(path.relative(baseDir, full)));
    }
  }
  return out.sort();
}

function isPublicSpecifier(spec: string): boolean {
  if (PUBLIC_PREFIXES.some((p) => spec.startsWith(p))) return true;
  if (spec === '/js' || spec === '/vendor' || spec === '/assets') return true;
  if (/^(?:https?:|data:|blob:|mailto:|#)/i.test(spec)) return true;
  return false;
}

function resolveCandidateFile(candidateNoExt: string): string | null {
  if (fs.existsSync(candidateNoExt) && fs.statSync(candidateNoExt).isFile()) {
    return candidateNoExt;
  }
  for (const ext of [...TS_EXTS, ...CSS_EXTS]) {
    const withExt = candidateNoExt + ext;
    if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
      return withExt;
    }
  }
  // Handle .js/.jsx import pointing to .ts/.tsx source (TS ESM convention)
  const ext = path.extname(candidateNoExt);
  if (ext === '.js' || ext === '.jsx') {
    const stem = candidateNoExt.slice(0, -ext.length);
    for (const tsExt of ['.ts', '.tsx']) {
      if (fs.existsSync(stem + tsExt) && fs.statSync(stem + tsExt).isFile()) {
        return stem + tsExt;
      }
    }
  }
  if (fs.existsSync(candidateNoExt) && fs.statSync(candidateNoExt).isDirectory()) {
    for (const ext2 of [...TS_EXTS, ...CSS_EXTS]) {
      const idx = path.join(candidateNoExt, `index${ext2}`);
      if (fs.existsSync(idx) && fs.statSync(idx).isFile()) {
        return idx;
      }
    }
  }
  return null;
}

function isLocalSpecifier(spec: string): boolean {
  return spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('@/') || spec.startsWith('/');
}

function resolveLocalSpecifier(
  fromAbs: string,
  srcAbs: string,
  spec: string,
): { kind: 'src'; absPath: string } | { kind: 'public' } | { kind: 'unresolved' } {
  if (isPublicSpecifier(spec)) {
    return { kind: 'public' };
  }
  spec = spec.replace(/\?.*$/, ''); // Vite queries such as ?raw name the same file
  let targetBase: string;
  if (spec.startsWith('@/')) {
    targetBase = path.join(srcAbs, spec.slice(2));
  } else if (spec.startsWith('./') || spec.startsWith('../')) {
    targetBase = path.resolve(path.dirname(fromAbs), spec);
  } else if (spec.startsWith('/src/')) {
    targetBase = path.join(path.dirname(srcAbs), spec.slice(1));
  } else {
    return { kind: 'unresolved' };
  }

  const found = resolveCandidateFile(targetBase);
  if (!found) {
    return { kind: 'unresolved' };
  }
  const realFound = fs.realpathSync(found);
  const realSrc = fs.realpathSync(srcAbs);
  if (realFound.startsWith(realSrc + path.sep)) {
    return { kind: 'src', absPath: realFound };
  }
  return { kind: 'public' };
}

function extractCssSpecifiers(cssText: string): string[] {
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const specs: string[] = [];
  const importRe = /@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^)\s;]+))(?:\s*\))?/gi;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(cleaned)) !== null) {
    const val = m[1] ?? m[2] ?? m[3];
    if (val) specs.push(val.trim());
  }
  const urlRe = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/gi;
  while ((m = urlRe.exec(cleaned)) !== null) {
    const val = m[1] ?? m[2] ?? m[3];
    if (val) specs.push(val.trim());
  }
  return specs;
}

function extractTsEdges(
  fileAbs: string,
  sourceText: string,
): { specifiers: string[]; nonLiterals: string[] } {
  const scriptKind = fileAbs.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : fileAbs.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : fileAbs.endsWith('.js') || fileAbs.endsWith('.mjs')
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileAbs, sourceText, ts.ScriptTarget.ES2022, true, scriptKind);

  const specifiers: string[] = [];
  const nonLiterals: string[] = [];
  const stringConsts = new Map<string, string>();

  function collectConsts(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) {
        stringConsts.set(node.name.text, node.initializer.text);
      }
    }
    ts.forEachChild(node, collectConsts);
  }
  collectConsts(sf);

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1
    ) {
      const arg = node.arguments[0]!;
      if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
        specifiers.push(arg.text);
      } else if (ts.isIdentifier(arg) && stringConsts.has(arg.text)) {
        specifiers.push(stringConsts.get(arg.text)!);
      } else {
        nonLiterals.push(arg.getText(sf));
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]!)
    ) {
      specifiers.push(node.arguments[0]!.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  return { specifiers, nonLiterals };
}

export function analyzeSrcReachability(webRootDir: string): ReachabilityReport {
  const rootDir = path.resolve(webRootDir);
  const srcAbs = path.join(rootDir, 'src');
  const errors: string[] = [];

  if (!fs.existsSync(srcAbs) || !fs.statSync(srcAbs).isDirectory()) {
    return {
      rootDir,
      allSrcFiles: [],
      productionReachable: [],
      testReachable: [],
      testOnlyFiles: [],
      unreachable: [],
      unresolvedEdges: [],
      nonLiteralImports: [],
      publicRefs: [],
      ok: false,
      errors: [`Missing src directory at ${srcAbs}`],
    };
  }

  const allSrcFiles = walkFiles(srcAbs, rootDir);
  const mainEntry = 'src/main.tsx';
  const mainAbs = path.join(rootDir, mainEntry);
  if (!fs.existsSync(mainAbs)) {
    errors.push(`Missing production entry: ${mainEntry}`);
  }

  const testRoots = allSrcFiles.filter(
    (f) =>
      f === 'src/test-setup.ts' ||
      /^src\/.*\.(test|spec)\.[^/]+$/.test(f),
  );

  const unresolvedEdges: ReachabilityEdge[] = [];
  const nonLiteralImports: ReachabilityEdge[] = [];
  const publicRefs: ReachabilityEdge[] = [];

  const scanGraph = (roots: string[]): Set<string> => {
    const visited = new Set<string>();
    const queue: string[] = [];

    for (const r of roots) {
      const abs = path.join(rootDir, r);
      if (fs.existsSync(abs)) {
        const real = toPosix(path.relative(fs.realpathSync(rootDir), fs.realpathSync(abs)));
        if (!visited.has(real)) {
          visited.add(real);
          queue.push(real);
        }
      }
    }

    while (queue.length > 0) {
      const rel = queue.shift()!;
      const abs = path.join(fs.realpathSync(rootDir), rel);
      const text = fs.readFileSync(abs, 'utf8');
      let specs: string[] = [];
      let nonLits: string[] = [];

      if (rel.endsWith('.css')) {
        specs = extractCssSpecifiers(text);
      } else if (TS_EXTS.some((e) => rel.endsWith(e))) {
        const res = extractTsEdges(abs, text);
        specs = res.specifiers;
        nonLits = res.nonLiterals;
      }

      for (const expr of nonLits) {
        nonLiteralImports.push({ from: rel, specifier: expr });
      }

      for (const spec of specs) {
        if (!isLocalSpecifier(spec)) continue;
        const resolved = resolveLocalSpecifier(abs, srcAbs, spec);
        if (resolved.kind === 'public') {
          publicRefs.push({ from: rel, specifier: spec });
        } else if (resolved.kind === 'unresolved') {
          unresolvedEdges.push({ from: rel, specifier: spec });
        } else {
          const targetRel = toPosix(path.relative(fs.realpathSync(rootDir), resolved.absPath));
          if (!visited.has(targetRel)) {
            visited.add(targetRel);
            queue.push(targetRel);
          }
        }
      }
    }

    return visited;
  };

  // LabRoute finds its pages with import.meta.glob, which this scan cannot follow.
  const labPages = allSrcFiles.filter((f) => /^src\/lab\/[^/]+\/index\.tsx$/.test(f));
  const prodSet = fs.existsSync(mainAbs) ? scanGraph([mainEntry, ...labPages]) : new Set<string>();
  const testSet = scanGraph(testRoots);

  const productionReachable = Array.from(prodSet).sort();
  const testReachable = Array.from(testSet).sort();
  const testOnlyFiles = testReachable
    .filter((f) => !prodSet.has(f) && isLegitimateTestOnly(f))
    .sort();
  const unreachable = allSrcFiles
    .filter((f) => !prodSet.has(f) && (!testSet.has(f) || !isLegitimateTestOnly(f)))
    .sort();

  if (productionReachable.length === 0) {
    errors.push('Production reachability graph is empty');
  }
  if (unresolvedEdges.length > 0) {
    errors.push(`Unresolved local edges: ${unresolvedEdges.length}`);
  }
  if (nonLiteralImports.length > 0) {
    errors.push(`Non-literal dynamic imports: ${nonLiteralImports.length}`);
  }
  if (unreachable.length > 0) {
    errors.push(`Unreachable src files: ${unreachable.length}`);
  }

  return {
    rootDir,
    allSrcFiles,
    productionReachable,
    testReachable,
    testOnlyFiles,
    unreachable,
    unresolvedEdges,
    nonLiteralImports,
    publicRefs,
    ok: errors.length === 0,
    errors,
  };
}

function isDirectCliRun(): boolean {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isDirectCliRun()) {
  const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const jsonFlag = process.argv.includes('--json');
  const report = analyzeSrcReachability(webRoot);
  if (jsonFlag) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `check:src — total=${report.allSrcFiles.length}, prod=${report.productionReachable.length}, testOnly=${report.testOnlyFiles.length}, unreachable=${report.unreachable.length}, unresolved=${report.unresolvedEdges.length}, nonLiteral=${report.nonLiteralImports.length}`,
    );
    if (report.testOnlyFiles.length > 0) {
      console.log(`test-only (${report.testOnlyFiles.length}):`);
      for (const f of report.testOnlyFiles) console.log(`  ${f}`);
    }
    if (report.unreachable.length > 0) {
      console.error(`unreachable (${report.unreachable.length}):`);
      for (const f of report.unreachable) console.error(`  ${f}`);
    }
    if (report.unresolvedEdges.length > 0) {
      console.error(`unresolved (${report.unresolvedEdges.length}):`);
      for (const e of report.unresolvedEdges) console.error(`  ${e.from} -> ${e.specifier}`);
    }
    if (report.nonLiteralImports.length > 0) {
      console.error(`non-literal imports (${report.nonLiteralImports.length}):`);
      for (const e of report.nonLiteralImports) console.error(`  ${e.from} -> ${e.specifier}`);
    }
  }
  process.exit(report.ok ? 0 : 1);
}
