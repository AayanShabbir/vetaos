import { createHash } from 'node:crypto';
import http from 'node:http';

import {
  DIGEST_RE,
  HEADER_VALUE_RE,
  ID_RE,
  LOOPBACK_HOSTS,
  RUN_STATES,
  detailCode,
  escapeDialogValue,
  requestEngine,
  tryParse,
} from './engineCommandService.mjs';
import {
  hasExactKeys,
  isNonBlankString,
  isPlainObject,
  isValidUtcInstant,
  ownValue,
  parseEngineUrl,
} from './ledgerReadService.mjs';

export const ENGINE_REQUEST_CHANNEL = 'vetaos:engine-request';
export const MAX_DIALOG_CODE_POINTS = 4000;

const KEYS = Object.freeze({
  create: [
    'operation',
    'goal',
    'kind',
    'repo',
    'baseSha',
    'leadHarness',
    'harnesses',
    'paths',
    'maxRuns',
    'maxMinutes',
  ],
  list: ['operation', 'before'],
  read: ['operation', 'requestId'],
  result: ['operation', 'requestId'],
  approve: ['operation', 'requestId', 'digest'],
  watch: ['operation', 'requestId', 'after'],
  stopBranch: ['operation', 'runId'],
  stopRequest: ['operation', 'requestId'],
  stopAll: ['operation'],
  tools: ['operation'],
  usage: ['operation', 'days'],
});
const KINDS = new Set(['change', 'report']);
const REQUEST_STATES = new Set(['draft', 'active', 'checking', 'done', 'needs_owner', 'stopped']);
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const BASE_SHA_RE = /^[0-9a-f]{40}$/;
const CURSOR_RE = /^[A-Za-z0-9_-]{1,64}:[0-9]{1,9}(,[A-Za-z0-9_-]{1,64}:[0-9]{1,9})*$/;
const MAX_CURSOR_CHARS = 4096;
const MAX_GOAL_CODE_POINTS = 2000;
const MAX_TEXT_CHARS = 256;
const MAX_READ_BYTES = 4_194_304;
const WATCH_MS = 20_000;
const WATCH_SETTLE_MS = 100;
const ALLOWED_CODES = new Set([
  'dispatch_requires_postgres',
  'bad_request',
  'bad_goal',
  'goal_too_long',
  'bad_kind',
  'bad_repo',
  'repo_unknown',
  'bad_base_sha',
  'bad_harnesses',
  'harness_disabled',
  'bad_lead_harness',
  'bad_path',
  'bad_max_runs',
  'bad_max_minutes',
  'bad_cursor',
  'request_not_found',
  'run_not_found',
  'not_draft',
  'digest_mismatch',
  'not_finished',
  'patch_mismatch',
]);
const DENIED = Object.freeze({ state: 'denied' });
const UNAVAILABLE = Object.freeze({ state: 'unavailable' });
const UNREACHABLE = Object.freeze({ state: 'unreachable' });
const ACCEPTED = Object.freeze({ state: 'accepted' });
const DECLINED = Object.freeze({ state: 'declined' });
const INDETERMINATE = Object.freeze({ state: 'indeterminate' });

const isId = (value) => typeof value === 'string' && ID_RE.test(value);
const isName = (value) => typeof value === 'string' && NAME_RE.test(value);
const isDigest = (value) => typeof value === 'string' && DIGEST_RE.test(value);
const isText = (value) => isNonBlankString(value) && value.isWellFormed() && !value.includes('\0');
const isShortText = (value) => isText(value) && value.length <= MAX_TEXT_CHARS;
const isDay = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const isCount = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const orNull = (check) => (value) => value === null || check(value);
const isOneOf = (set) => (value) => typeof value === 'string' && set.has(value);
const isString = (value) => typeof value === 'string';
const isBoolean = (value) => typeof value === 'boolean';

function isPath(value) {
  if (!isText(value) || [...value].length > 200) return false;
  if (value.startsWith('/') || value.includes('\\')) return false;
  const core = value.endsWith('/') ? value.slice(0, -1) : value;
  return core.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

const isPathList = (value) =>
  Array.isArray(value) && value.length >= 1 && value.length <= 50 && value.every(isPath);
const isNameList = (value) =>
  Array.isArray(value) && value.length >= 1 && value.every(isName) && new Set(value).size === value.length;
const isMaxRuns = (value) => isCount(value, 1, 20);
const isMaxMinutes = (value) => isCount(value, 5, 480);
const isAccounts = (value) =>
  isPlainObject(value) && Object.entries(value).every(([name, account]) => isName(name) && isText(account));

// Python's json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=True), as the Engine hashes it.
export function canonicalTerms(terms) {
  const sorted = (value) =>
    isPlainObject(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, sorted(value[key])]),
        )
      : value;
  return JSON.stringify(sorted(terms)).replace(
    /[\u007f-\uffff]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

// Copies exactly the checked keys. Any deviation rejects the whole reply.
function project(raw, checks) {
  const keys = Object.keys(checks);
  if (!isPlainObject(raw) || !hasExactKeys(raw, keys)) throw new Error('malformed');
  const out = {};
  for (const key of keys) {
    out[key] = ownValue(raw, key);
    if (!checks[key](out[key])) throw new Error('malformed');
  }
  return out;
}

const TERM_CHECKS = Object.freeze({
  goal: isText,
  kind: isOneOf(KINDS),
  repo: isName,
  base_sha: (value) => isString(value) && BASE_SHA_RE.test(value),
  lead_harness: isName,
  harnesses: isNameList,
  paths: isPathList,
  max_runs: isMaxRuns,
  max_minutes: isMaxMinutes,
  host: isText,
  accounts: isAccounts,
  roles_sha256: isDigest,
  harnesses_dir_sha256: isDigest,
  repo_sha256: isDigest,
});

const isAmount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isTokens = (value) => Number.isSafeInteger(value) && value >= 0;
const isSource = (value) => typeof value === 'string' && /^[a-z_]{1,32}$/.test(value);
const nested = (checks) => (value) => Boolean(project(value, checks));

// What a run used. Null means unknown, never zero.
const RUN_USAGE_CHECKS = Object.freeze({
  tokens_in: orNull(isTokens),
  tokens_out: orNull(isTokens),
  tokens_cached: orNull(isTokens),
  cost_usd: orNull(isAmount),
  cost_source: orNull(isSource),
});

const totalOf = (check) => nested({ known: orNull(check), unknown_runs: isTokens });
const TOTAL_USAGE_CHECKS = Object.freeze({
  tokens_in: totalOf(isTokens),
  tokens_out: totalOf(isTokens),
  tokens_cached: totalOf(isTokens),
  cost_usd: totalOf(isAmount),
  cost_sources: (value) => Array.isArray(value) && value.every(isSource),
});

const RUN_CHECKS = Object.freeze({
  run_id: isId,
  parent_run_id: orNull(isId),
  harness: isName,
  kind: isNonBlankString,
  state: isOneOf(RUN_STATES),
  retry_of: orNull(isId),
  usage: nested(RUN_USAGE_CHECKS),
});

const isRuns = (value) => Array.isArray(value) && value.every(nested(RUN_CHECKS));

const SUMMARY_CHECKS = Object.freeze({
  request_id: isId,
  state: isOneOf(REQUEST_STATES),
  reason: orNull(isString),
  checked: isBoolean,
  kind: isOneOf(KINDS),
  goal: isText,
  repo: isName,
  lead_harness: isName,
  harnesses: isNameList,
  runs_used: (value) => isCount(value, 0, 1000),
  max_runs: isMaxRuns,
});

const LIST_ROW_CHECKS = Object.freeze({
  ...SUMMARY_CHECKS,
  created_at: isValidUtcInstant,
  deadline_at: orNull(isValidUtcInstant),
  run_states: (value) => Array.isArray(value) && value.every(isOneOf(RUN_STATES)),
});

const REQUEST_CHECKS = Object.freeze({
  ...SUMMARY_CHECKS,
  base_sha: TERM_CHECKS.base_sha,
  paths: isPathList,
  max_minutes: isMaxMinutes,
  repair_rounds: (value) => isCount(value, 0, 1000),
  patch_sha256: orNull(isDigest),
  digest: isDigest,
  terms: isPlainObject,
  runs: isRuns,
  usage: nested(TOTAL_USAGE_CHECKS),
});

const RESULT_CHECKS = Object.freeze({
  request_id: isId,
  kind: isOneOf(KINDS),
  state: isOneOf(new Set(['done', 'needs_owner', 'stopped'])),
  reason: orNull(isString),
  checked: isBoolean,
  run_id: orNull(isId),
  harness: orNull(isName),
  run_kind: orNull(isNonBlankString),
  code: orNull(isString),
  report: orNull(isString),
  patch: orNull(isString),
  patch_sha256: orNull(isDigest),
  runs: isRuns,
  usage: nested(TOTAL_USAGE_CHECKS),
});

const EVENT_CHECKS = Object.freeze({
  run_id: isId,
  seq: (value) => isCount(value, 1, 999_999_999),
  type: isNonBlankString,
  state: orNull(isString),
  at: isValidUtcInstant,
  payload: orNull(isPlainObject),
});

// Nothing unfinished is checked, and a change is finished only by its check and review. A finished report can
// be unchecked: it ended before reports were checked. A reply that says otherwise is not believed.
function assertChecked(item) {
  const done = item.state === 'done';
  if (item.checked ? !done : done && item.kind === 'change') throw new Error('malformed');
  return item;
}

function projectList(parsed) {
  const { requests, next } = project(parsed, { requests: Array.isArray, next: orNull(isId) });
  const rows = requests.map((row) => assertChecked(project(row, LIST_ROW_CHECKS)));
  if (new Set(rows.map((row) => row.request_id)).size !== rows.length) throw new Error('malformed');
  return { requests: rows, next };
}

function projectRequest(parsed, requestId) {
  const request = assertChecked(project(parsed, REQUEST_CHECKS));
  if (request.request_id !== requestId) throw new Error('malformed');
  return request;
}

function projectResult(parsed, requestId) {
  const result = assertChecked(project(parsed, RESULT_CHECKS));
  if (result.request_id !== requestId) throw new Error('malformed');
  const hash = result.patch === null ? null : createHash('sha256').update(result.patch, 'utf8').digest('hex');
  if (hash !== result.patch_sha256) throw new Error('malformed');
  return result;
}

const TOOL_CHECKS = Object.freeze({
  harness: isName,
  enabled: isBoolean,
  version: orNull(isShortText),
  queued: isTokens,
  last_run_at: orNull(isValidUtcInstant),
  last_run_ok: orNull(isBoolean),
  last_error: orNull(isShortText),
});

const DAILY_TOTAL_CHECKS = Object.freeze({
  day: isDay,
  harness: isName,
  model: orNull(isShortText),
  runs: isTokens,
  tokens_in: totalOf(isTokens),
  tokens_out: totalOf(isTokens),
  tokens_cached: totalOf(isTokens),
  cost_usd: totalOf(isAmount),
  cost_sources: (value) => Array.isArray(value) && value.every(isSource),
});

const USAGE_CHECKS = Object.freeze({
  days: (value) => isCount(value, 1, 400),
  from: isDay,
  to: isDay,
  longest_run_seconds: orNull(isAmount),
  totals: (value) => Array.isArray(value) && value.every(nested(DAILY_TOTAL_CHECKS)),
});

function projectTools(parsed) {
  const { tools } = project(parsed, { tools: Array.isArray });
  const rows = tools.map((tool) => project(tool, TOOL_CHECKS));
  if (new Set(rows.map((row) => row.harness)).size !== rows.length) throw new Error('malformed');
  return { tools: rows };
}

function projectUsage(parsed, requestedDays) {
  const usage = project(parsed, USAGE_CHECKS);
  if (requestedDays !== null && usage.days !== requestedDays) throw new Error('malformed');
  return usage;
}

// The dialog text is read back from the very string that is hashed, so both always agree.
function approvalOf(request, workspaceId) {
  const canonical = canonicalTerms(project(request.terms, TERM_CHECKS));
  const digest = createHash('sha256').update(canonical, 'utf8').digest('hex');
  const shown = JSON.parse(canonical);
  const labels = {
    goal: 'Goal',
    kind: 'Kind',
    repo: 'Repository',
    base_sha: 'Base commit',
    lead_harness: 'Lead harness',
    harnesses: 'Allowed harness',
    paths: 'Path',
    max_runs: 'Max runs',
    max_minutes: 'Max minutes',
    host: 'Host',
    accounts: 'Account',
    roles_sha256: 'Roles hash',
    harnesses_dir_sha256: 'Harness modules hash',
    repo_sha256: 'Repository module hash',
  };
  const lines = [
    `Workspace: ${escapeDialogValue(workspaceId)}`,
    `Request: ${escapeDialogValue(request.request_id)}`,
  ];
  for (const key of Object.keys(TERM_CHECKS)) {
    const value = shown[key];
    if (Array.isArray(value)) {
      for (const item of value) lines.push(`${labels[key]}: ${escapeDialogValue(item)}`);
    } else if (isPlainObject(value)) {
      for (const [name, item] of Object.entries(value)) {
        lines.push(`${labels[key]} ${escapeDialogValue(name)}: ${escapeDialogValue(item)}`);
      }
    } else {
      lines.push(`${labels[key]}: ${escapeDialogValue(String(value))}`);
    }
  }
  lines.push(`Digest: ${digest}`);
  return { digest, detail: lines.join('\n') };
}

// Complete messages only: a cut-off tail is dropped here and sent again after the cursor.
export function parseStream(text, after) {
  const events = [];
  let cursor = after;
  for (const block of text.split('\n\n').slice(0, -1)) {
    const fields = {};
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      const match = /^(id|event|data): (.*)$/.exec(line);
      if (!match || match[1] in fields) throw new Error('malformed');
      fields[match[1]] = match[2];
    }
    if (Object.keys(fields).length === 0) continue;
    if (fields.event === 'end') return { events, after: cursor, ended: true };
    if (fields.event !== 'event' || !isCursor(fields.id)) throw new Error('malformed');
    events.push(project(JSON.parse(fields.data), EVENT_CHECKS));
    cursor = fields.id;
  }
  return { events, after: cursor, ended: false };
}

function isCursor(value) {
  return typeof value === 'string' && value.length <= MAX_CURSOR_CHARS && CURSOR_RE.test(value);
}

// shortcut: one stream connection per batch, move to a pushed channel when many requests are watched at once.
// Resolves shortly after the first event, at the end of the stream, or after watchMs of quiet.
function readStream({ host, port, path, sessionToken, workspaceId, timeoutMs, watchMs }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let text = '';
    let status = 0;
    let settling = false;
    let timer;
    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.destroy();
      settle(value);
    };
    const done = () => finish(resolve, { status, body: text });
    const request = http.request({
      host,
      port,
      method: 'GET',
      path,
      agent: false,
      headers: {
        Accept: 'text/event-stream',
        'X-Session-Token': sessionToken,
        'X-Workspace-Id': workspaceId,
      },
    });
    timer = setTimeout(() => finish(reject, new Error('timeout')), timeoutMs);
    request.on('error', () => finish(reject, new Error('network')));
    request.on('response', (res) => {
      status = res.statusCode ?? 0;
      clearTimeout(timer);
      timer = setTimeout(done, watchMs);
      res.setEncoding('utf8');
      res.on('error', done);
      res.on('aborted', done);
      res.on('end', done);
      res.on('data', (chunk) => {
        if (settled) return;
        text += chunk;
        if (text.length > MAX_READ_BYTES) {
          done();
        } else if (!settling && status === 200 && /^data: .*\n\n/m.test(text)) {
          settling = true;
          clearTimeout(timer);
          timer = setTimeout(done, WATCH_SETTLE_MS);
        }
      });
    });
    request.end();
  });
}

function failureOf(response) {
  if (response.status === 401 || response.status === 403) return DENIED;
  if (response.status < 400) return null;
  const parsed = tryParse(response.body);
  const code = parsed.ok ? detailCode(parsed.value, ALLOWED_CODES) : null;
  if (code) return { state: 'rejected', code };
  return response.status < 500 ? { state: 'rejected', code: 'unspecified' } : null;
}

function isValidPayload(operation, fields) {
  if ('requestId' in fields && !isId(fields.requestId)) return false;
  if (operation === 'approve') return isDigest(fields.digest);
  if (operation === 'stopBranch') return isId(fields.runId);
  if (operation === 'list') return fields.before === null || isId(fields.before);
  if (operation === 'watch') return fields.after === null || isCursor(fields.after);
  if (operation === 'usage') return fields.days === null || isCount(fields.days, 1, 400);
  if (operation !== 'create') return true;
  return (
    isText(fields.goal) &&
    isOneOf(KINDS)(fields.kind) &&
    isName(fields.repo) &&
    TERM_CHECKS.base_sha(fields.baseSha) &&
    isNameList(fields.harnesses) &&
    fields.harnesses.includes(fields.leadHarness) &&
    isPathList(fields.paths) &&
    isMaxRuns(fields.maxRuns) &&
    isMaxMinutes(fields.maxMinutes)
  );
}

const isIdList = (value) => Array.isArray(value) && value.every(isId);

function interpretMutation(operation, response, requestId) {
  const failure = failureOf(response);
  if (failure) return failure;
  const parsed = tryParse(response.body);
  if (![200, 201].includes(response.status) || !parsed.ok || !isPlainObject(parsed.value)) return INDETERMINATE;
  const body = parsed.value;
  if (operation === 'create') {
    return body.state === 'draft' && isId(body.request_id)
      ? { state: 'accepted', request_id: body.request_id }
      : INDETERMINATE;
  }
  if (operation === 'approve') {
    return body.state === 'active' && body.request_id === requestId ? ACCEPTED : INDETERMINATE;
  }
  if (operation === 'stopAll') return isIdList(body.stopped_requests) ? ACCEPTED : INDETERMINATE;
  if (!isIdList(body.stopped) || !isIdList(body.cancelled)) return INDETERMINATE;
  if (operation === 'stopBranch' || body.state === 'stopped') return ACCEPTED;
  // The Engine answers 200 for a draft or a finished request too, and leaves its state as it was.
  return ['draft', 'done'].includes(body.state) ? { state: 'rejected', code: 'not_stoppable' } : INDETERMINATE;
}

export function createEngineRequestService({
  engineUrl,
  sessionToken,
  workspaceId,
  trustedOrigin,
  getTrustedFrame,
  confirm,
  timeoutMs = 5000,
  watchMs = WATCH_MS,
  now = Date.now,
} = {}) {
  if (typeof trustedOrigin !== 'string') throw new TypeError('trustedOrigin is required');
  let parsedOrigin;
  try {
    parsedOrigin = new URL(trustedOrigin);
  } catch {
    throw new TypeError('trustedOrigin must be a valid URL');
  }
  if (parsedOrigin.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsedOrigin.hostname.toLowerCase())) {
    throw new Error('trustedOrigin must be a loopback http origin');
  }
  if (typeof getTrustedFrame !== 'function') throw new TypeError('getTrustedFrame is required');
  if (typeof confirm !== 'function') throw new TypeError('confirm is required');

  const target = parseEngineUrl(engineUrl);
  const configured =
    target !== null &&
    [sessionToken, workspaceId].every((value) => typeof value === 'string' && HEADER_VALUE_RE.test(value));
  const stats = { denied: 0, calls: 0, refusedConfig: target === null };

  const deny = (code) => {
    stats.denied += 1;
    throw new Error(code);
  };

  const send = async (method, path, payload) => {
    const response = await requestEngine({
      ...target,
      method,
      path,
      body: payload === null || payload === undefined ? payload : JSON.stringify(payload),
      sessionToken,
      workspaceId,
      timeoutMs,
      maxBytes: MAX_READ_BYTES,
    });
    // A reply that carries the session token never leaves main.
    if (response.body.includes(sessionToken)) throw new Error('malformed');
    return response;
  };

  // A read: `projectBody` turns a 200 body into checked data or throws.
  const read = async (fetchResponse, projectBody) => {
    let response;
    try {
      response = await fetchResponse();
    } catch (error) {
      return ['network', 'timeout'].includes(error.message) ? UNREACHABLE : UNAVAILABLE;
    }
    const failure = failureOf(response);
    if (failure) return failure;
    if (response.status !== 200 || response.body.includes(sessionToken)) return UNAVAILABLE;
    try {
      return { state: 'live', fetched_at: new Date(now()).toISOString(), ...projectBody(response.body) };
    } catch {
      return UNAVAILABLE;
    }
  };

  const readRequest = (requestId) =>
    read(
      () => send('GET', `/engine/v1/requests/${encodeURIComponent(requestId)}`),
      (body) => ({ request: projectRequest(JSON.parse(body), requestId) }),
    );

  const handleInvoke = async (event, request) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame) deny('DENIED:untrusted-sender');
    let sameOrigin = false;
    try {
      sameOrigin = new URL(frame.url).origin === parsedOrigin.origin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) deny('DENIED:untrusted-sender');

    if (!isPlainObject(request)) deny('DENIED:malformed-request');
    let operation;
    const fields = {};
    try {
      operation = ownValue(request, 'operation');
    } catch {
      deny('DENIED:malformed-request');
    }
    if (typeof operation !== 'string' || !Object.hasOwn(KEYS, operation)) deny('DENIED:unknown-op');
    if (!hasExactKeys(request, KEYS[operation])) deny('DENIED:malformed-request');
    try {
      for (const key of KEYS[operation]) fields[key] = ownValue(request, key);
    } catch {
      deny('DENIED:malformed-request');
    }
    if (!isValidPayload(operation, fields)) deny('DENIED:malformed-request');

    stats.calls += 1;
    if (operation === 'create' && [...fields.goal].length > MAX_GOAL_CODE_POINTS) {
      return { state: 'rejected', code: 'goal_too_long' };
    }
    if (!configured) return UNAVAILABLE;

    const { requestId } = fields;
    const requestPath = `/engine/v1/requests/${encodeURIComponent(requestId ?? '')}`;

    if (operation === 'tools') {
      return read(
        () => send('GET', '/engine/v1/tools'),
        (body) => projectTools(JSON.parse(body)),
      );
    }
    if (operation === 'usage') {
      const query = fields.days === null ? '' : `?days=${fields.days}`;
      return read(
        () => send('GET', `/engine/v1/usage/daily${query}`),
        (body) => projectUsage(JSON.parse(body), fields.days),
      );
    }
    if (operation === 'list') {
      const query = fields.before === null ? '' : `?before=${encodeURIComponent(fields.before)}`;
      return read(
        () => send('GET', `/engine/v1/requests${query}`),
        (body) => projectList(JSON.parse(body)),
      );
    }
    if (operation === 'read') {
      const result = await readRequest(requestId);
      if (result.state !== 'live') return result;
      const { terms: _terms, ...shown } = result.request;
      return { ...result, request: shown };
    }
    if (operation === 'result') {
      return read(
        () => send('GET', `${requestPath}/result`),
        (body) => ({ result: projectResult(JSON.parse(body), requestId) }),
      );
    }
    if (operation === 'watch') {
      const query = fields.after === null ? '' : `?after=${encodeURIComponent(fields.after)}`;
      return read(
        () =>
          readStream({
            ...target,
            path: `${requestPath}/stream${query}`,
            sessionToken,
            workspaceId,
            timeoutMs,
            watchMs,
          }),
        (body) => parseStream(body, fields.after),
      );
    }

    let path;
    let payload = null;
    if (operation === 'create') {
      path = '/engine/v1/requests';
      payload = {
        goal: fields.goal,
        kind: fields.kind,
        repo: fields.repo,
        base_sha: fields.baseSha,
        lead_harness: fields.leadHarness,
        harnesses: fields.harnesses,
        paths: fields.paths,
        max_runs: fields.maxRuns,
        max_minutes: fields.maxMinutes,
      };
    } else if (operation === 'approve') {
      const current = await readRequest(requestId);
      if (current.state !== 'live') return current;
      if (current.request.state !== 'draft') return { state: 'rejected', code: 'not_draft' };
      let approval;
      try {
        approval = approvalOf(current.request, workspaceId);
      } catch {
        return UNAVAILABLE;
      }
      if (approval.digest !== current.request.digest) return { state: 'rejected', code: 'digest_mismatch' };
      // The owner held the button on these terms. Other terms need a new look and a new hold.
      if (approval.digest !== fields.digest) return { state: 'rejected', code: 'digest_changed' };
      // Text too long to show is refused, never shortened.
      if ([...approval.detail].length > MAX_DIALOG_CODE_POINTS) {
        return { state: 'rejected', code: 'content_too_long' };
      }
      let confirmed = false;
      try {
        confirmed =
          (await confirm({
            title: 'Approve Engine request',
            message: 'Confirm the request shown below.',
            detail: approval.detail,
          })) === true;
      } catch {
        confirmed = false;
      }
      if (!confirmed) return DECLINED;
      path = `${requestPath}/approve`;
      payload = { digest: approval.digest };
    } else if (operation === 'stopBranch') {
      path = `/engine/v1/runs/${encodeURIComponent(fields.runId)}/stop-branch`;
    } else if (operation === 'stopRequest') {
      path = `${requestPath}/stop`;
    } else {
      path = '/engine/v1/dispatch/stop-all';
    }

    try {
      return interpretMutation(operation, await send('POST', path, payload), requestId);
    } catch (error) {
      // Without a connection nothing was sent, so nothing can have happened.
      return error.connected === false ? UNREACHABLE : INDETERMINATE;
    }
  };

  return { handleInvoke, getStats: () => ({ ...stats }) };
}
