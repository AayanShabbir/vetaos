import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { writeManifest, verifyManifest } from '../scripts/smoke-bundle.mjs';

function makeBundle(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-manifest-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const appRoot = path.join(root, 'resources', 'app');
  fs.mkdirSync(path.join(appRoot, 'desktop', 'src'), { recursive: true });
  fs.mkdirSync(path.join(appRoot, 'web', 'dist'), { recursive: true });
  fs.writeFileSync(path.join(appRoot, 'package.json'), '{"main":"desktop/src/main.mjs"}\n');
  fs.writeFileSync(path.join(appRoot, 'desktop', 'src', 'main.mjs'), 'export {};\n');
  fs.writeFileSync(path.join(appRoot, 'web', 'dist', 'index.html'), '<div id="root"></div>\n');
  const manifest = writeManifest(root);
  return { root, manifest };
}

test('manifest verification detects a removed asset', (t) => {
  const { root, manifest } = makeBundle(t);
  fs.rmSync(path.join(root, 'resources', 'app', 'web', 'dist', 'index.html'));
  assert.throws(
    () => verifyManifest(root, manifest),
    (error) =>
      error.message === 'P9A_ASSET_MISSING resources/app/web/dist/index.html' &&
      error.code === 'P9A_ASSET_MISSING',
  );
});

test('manifest verification rejects a modified asset', (t) => {
  const { root, manifest } = makeBundle(t);
  fs.writeFileSync(path.join(root, 'resources', 'app', 'web', 'dist', 'index.html'), 'tampered\n');
  assert.throws(
    () => verifyManifest(root, manifest),
    (error) =>
      error.message === 'P9A_ASSET_MISMATCH resources/app/web/dist/index.html' &&
      error.code === 'P9A_ASSET_MISMATCH',
  );
});
