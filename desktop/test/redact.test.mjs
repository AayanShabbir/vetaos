import assert from 'node:assert/strict';
import test from 'node:test';

import { createLogger, redactLogLine } from '../src/redact.mjs';

const FIXTURE_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.secret-payload.signature';
const FIXTURE_TITLE = 'Project Nightfall';
const FIXTURE_PATH = '/Users/alice/private/workspaces/secret-plan.md';
const FIXTURE_WIN_PATH = 'C:\\Users\\alice\\AppData\\secret.txt';

test('redaction strips bearer tokens, workspace titles, and host paths', () => {
  const line = `Authorization: Bearer ${FIXTURE_TOKEN} title=${FIXTURE_TITLE} path=${FIXTURE_PATH} win=${FIXTURE_WIN_PATH}`;
  const out = redactLogLine(line, [FIXTURE_TITLE]);
  assert.ok(!out.includes(FIXTURE_TOKEN));
  assert.ok(!out.includes(FIXTURE_TITLE));
  assert.ok(!out.includes(FIXTURE_PATH));
  assert.ok(!out.includes('/Users/alice'));
  assert.ok(!out.includes('C:\\Users\\alice'));
  assert.ok(out.includes('Bearer [REDACTED]'));
  assert.ok(out.includes('[REDACTED_PATH]'));
});

test('logger emits bounded error fields only and redacts all output', () => {
  const chunks = [];
  const logger = createLogger({
    stream: { write: (chunk) => chunks.push(chunk) },
    titles: [FIXTURE_TITLE],
  });
  logger.error({
    phase: 'workspace-read',
    error_class: 'TooLarge',
    command_id: null,
    message: `Bearer ${FIXTURE_TOKEN} ${FIXTURE_TITLE} ${FIXTURE_PATH}`,
    workspaces: [{ workspace_id: 'secret', name: FIXTURE_TITLE }],
  });
  logger.log(`raw Bearer ${FIXTURE_TOKEN} ${FIXTURE_TITLE} ${FIXTURE_PATH}`);
  const raw = chunks.join('');
  assert.ok(!raw.includes(FIXTURE_TOKEN));
  assert.ok(!raw.includes(FIXTURE_TITLE));
  assert.ok(!raw.includes('/Users/alice'));
  const errorRecord = JSON.parse(chunks[0]);
  assert.deepEqual(Object.keys(errorRecord).sort(), ['command_id', 'error_class', 'phase', 'version']);
});
