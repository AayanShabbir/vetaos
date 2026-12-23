import { createHash } from 'node:crypto';
import http from 'node:http';

import {
  hasExactKeys,
  isNonBlankString,
  isPlainObject,
  isValidUtcInstant,
  ownValue,
  parseEngineUrl,
} from './ledgerReadService.mjs';

export const ENGINE_COMMAND_CHANNEL = 'vetaos:engine-command';

const OPERATIONS = new Set(['getRun', 'cancel', 'approve', 'reconcile']);
const KEYS = Object.freeze({
  getRun: ['operation', 'commandId'],
  cancel: ['operation', 'commandId'],
  approve: ['operation', 'commandId', 'protocolId', 'protocolDigest', 'taskKey', 'command'],
  reconcile: ['operation', 'commandId', 'runId', 'verdict', 'evidence'],
});
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const DIGEST_RE = /^[0-9a-f]{64}$/;
const VERDICTS = new Set(['succeeded', 'failed', 'not_applied']);
export const RUN_STATES = new Set(['queued', 'running', 'stopping', 'succeeded', 'failed', 'cancelled', 'unknown']);
const RUN_KEYS = [
  'run_id',
  'command_id',
  'state',
  'protocol_id',
  'task_key',
  'content_sha256',
  'started_at',
  'ended_at',
  'receipt_ref',
  'error_code',
];
const ALLOWED_CODES = new Set([
  'content_too_long',
  'command_cancelled',
  'CommandIdConflict',
  'CommandNotCancellable',
  'RunNotFound',
  'StaleSequence',
  'Superseded',
  'approval_content_mismatch',
  'approval_expired',
  'approval_missing',
  'approval_not_found',
  'command_already_claimed',
  'owner_lost',
  'unresolved_attempt',
  'run_in_progress',
  'outcome_unknown',
  'executor_disabled',
  'saturated',
  'adapter_rejected',
  'store_unavailable',
  'legacy_route_removed',
  'command_id_required',
  'payload_too_large',
  'length_required',
]);
export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);
const MAX_RESPONSE_BYTES = 65536;
const MAX_COMMAND_CODE_POINTS = 4000;
const MAX_EVIDENCE_BYTES = 4096;
const MAX_ID_CHARS = 128;
const MAX_TEXT_CHARS = 256;
export const HEADER_VALUE_RE = /^[\x21-\x7e]+$/;
const DENIED = Object.freeze({ state: 'denied' });
const UNAVAILABLE = Object.freeze({ state: 'unavailable' });
const ACCEPTED = Object.freeze({ state: 'accepted' });
const DECLINED = Object.freeze({ state: 'declined' });
const INDETERMINATE = Object.freeze({ state: 'indeterminate' });

export function commandDigest({ taskKey, command, protocolId, protocolDigest } = {}) {
  const canonical = JSON.stringify({
    command,
    protocol_digest: protocolDigest,
    protocol_id: protocolId,
    task_key: taskKey,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function escapeDialogValue(value) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (ch) => `\\u{${ch.codePointAt(0).toString(16).toUpperCase()}}`);
}

export function createDialogConfirm({ dialog, getWindow } = {}) {
  return async (spec) => {
    try {
      const win = typeof getWindow === 'function' ? getWindow() : null;
      const options = {
        type: 'question',
        title: spec.title,
        message: spec.message,
        detail: spec.detail,
        buttons: ['Cancel', 'Confirm'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      };
      const result = win
        ? await dialog.showMessageBox(win, options)
        : await dialog.showMessageBox(options);
      return Boolean(result && result.response === 1);
    } catch {
      return false;
    }
  };
}

export function requestEngine({
  host,
  port,
  method,
  path,
  body,
  sessionToken,
  workspaceId,
  timeoutMs,
  maxBytes = MAX_RESPONSE_BYTES,
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let response = null;
    let connected = false;
    const lost = (message) => Object.assign(new Error(message), { connected });
    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        request.destroy();
      } catch {
        // Request already closed.
      }
      if (response && !response.destroyed) response.destroy();
      settle(value);
    };
    const timer = setTimeout(() => finish(reject, lost('timeout')), timeoutMs);
    const headers = {
      Accept: 'application/json',
      'X-Session-Token': sessionToken,
      'X-Workspace-Id': workspaceId,
    };
    if (body === null) {
      headers['Content-Length'] = '0';
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(body, 'utf8'));
    }
    const request = http.request({ host, port, method, path, agent: false, headers });

    request.on('socket', (socket) => socket.once('connect', () => (connected = true)));
    request.on('error', () => finish(reject, lost('network')));
    request.on('response', (res) => {
      response = res;
      if (settled) {
        res.destroy();
        return;
      }
      res.on('aborted', () => finish(reject, new Error('malformed')));
      res.on('error', () => finish(reject, new Error('network')));
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total > maxBytes) {
          finish(reject, new Error('too_large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (settled) return;
        finish(resolve, { status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
      });
    });

    request.end(body === null || body === undefined ? undefined : body);
  });
}

export function detailCode(parsed, allowed = ALLOWED_CODES) {
  if (!isPlainObject(parsed)) return null;
  let detail;
  try {
    detail = ownValue(parsed, 'detail');
  } catch {
    return null;
  }
  if (typeof detail !== 'string') return null;
  const match = /^([A-Za-z_]+): /.exec(detail);
  if (!match || !allowed.has(match[1])) return null;
  return match[1];
}

export function tryParse(body) {
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch {
    return { ok: false, value: null };
  }
}

function projectGetRun(parsed, requestedCommandId, sessionToken, workspaceId) {
  if (!isPlainObject(parsed) || !hasExactKeys(parsed, ['run', 'readback'])) {
    throw new Error('malformed');
  }
  const rawRun = ownValue(parsed, 'run');
  const rawReadback = ownValue(parsed, 'readback');
  if (!isPlainObject(rawRun) || !hasExactKeys(rawRun, RUN_KEYS)) throw new Error('malformed');
  const run = {};
  for (const key of RUN_KEYS) run[key] = ownValue(rawRun, key);
  for (const key of ['run_id', 'command_id', 'protocol_id', 'task_key']) {
    if (['protocol_id', 'task_key'].includes(key) && run[key] === null) continue;
    if (!isNonBlankString(run[key]) || run[key].length > MAX_ID_CHARS) throw new Error('malformed');
  }
  if (run.command_id !== requestedCommandId) throw new Error('malformed');
  if (typeof run.state !== 'string' || !RUN_STATES.has(run.state)) throw new Error('malformed');
  if (run.content_sha256 !== null && (typeof run.content_sha256 !== 'string' || !DIGEST_RE.test(run.content_sha256))) {
    throw new Error('malformed');
  }
  if (!isValidUtcInstant(run.started_at)) throw new Error('malformed');
  if (run.ended_at !== null && !isValidUtcInstant(run.ended_at)) throw new Error('malformed');
  if (run.receipt_ref !== null && (!isNonBlankString(run.receipt_ref) || run.receipt_ref.length > MAX_TEXT_CHARS)) {
    throw new Error('malformed');
  }
  if (run.error_code !== null && (!isNonBlankString(run.error_code) || run.error_code.length > MAX_TEXT_CHARS)) {
    throw new Error('malformed');
  }
  let readback = null;
  if (rawReadback !== null) {
    if (!isPlainObject(rawReadback) || !hasExactKeys(rawReadback, ['status'])) {
      throw new Error('malformed');
    }
    const status = ownValue(rawReadback, 'status');
    if (!isNonBlankString(status) || status.length > MAX_TEXT_CHARS) throw new Error('malformed');
    readback = { status };
  }
  for (const value of [...Object.values(run), readback && readback.status]) {
    if (typeof value !== 'string') continue;
    for (const secret of [sessionToken, workspaceId]) {
      if (isNonBlankString(secret) && value.includes(secret)) throw new Error('malformed');
    }
  }
  return { run, readback };
}

function interpretGetRun(response, requestedCommandId, sessionToken, workspaceId) {
  if (response.status === 401 || response.status === 403) return DENIED;
  if (response.status === 200) {
    try {
      const parsed = JSON.parse(response.body);
      return { state: 'live', ...projectGetRun(parsed, requestedCommandId, sessionToken, workspaceId) };
    } catch {
      return UNAVAILABLE;
    }
  }
  const parsed = tryParse(response.body);
  if (response.status >= 400 && response.status < 500) {
    const code = parsed.ok ? detailCode(parsed.value) : null;
    if (code) return { state: 'rejected', code };
  }
  return UNAVAILABLE;
}

function interpretMutation(operation, response) {
  if (response.status === 401 || response.status === 403) return DENIED;
  const parsed = tryParse(response.body);
  if (response.status >= 400) {
    const code = parsed.ok ? detailCode(parsed.value) : null;
    if (code) return { state: 'rejected', code };
    if (response.status < 500) return { state: 'rejected', code: 'unspecified' };
  }
  if (response.status === 200 || response.status === 202) {
    if (!parsed.ok || !isPlainObject(parsed.value)) return INDETERMINATE;
    if (operation === 'approve') {
      return parsed.value.status === 'approved' ? ACCEPTED : INDETERMINATE;
    }
    if (operation === 'cancel') {
      return parsed.value.status === 'cancelled' || parsed.value.status === 'stopping'
        ? ACCEPTED
        : INDETERMINATE;
    }
    return ACCEPTED;
  }
  return INDETERMINATE;
}

function isValidId(value) {
  return typeof value === 'string' && ID_RE.test(value) && !value.startsWith('content:');
}

export function createEngineCommandService({
  engineUrl,
  sessionToken,
  workspaceId,
  trustedOrigin,
  getTrustedFrame,
  confirm,
  timeoutMs = 5000,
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
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const expectedOrigin = parsedOrigin.origin;
  const stats = {
    denied: 0,
    deniedSenders: 0,
    deniedOps: 0,
    calls: 0,
    refusedConfig: parseEngineUrl(engineUrl) === null,
  };

  const deny = (code, kind) => {
    stats.denied += 1;
    if (kind === 'sender') stats.deniedSenders += 1;
    else stats.deniedOps += 1;
    throw new Error(code);
  };

  const handleInvoke = async (event, request) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame) {
      deny('DENIED:untrusted-sender', 'sender');
    }
    let sameOrigin = false;
    try {
      sameOrigin = new URL(frame.url).origin === expectedOrigin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) deny('DENIED:untrusted-sender', 'sender');

    if (!isPlainObject(request)) deny('DENIED:malformed-request', 'op');
    let operation;
    try {
      operation = ownValue(request, 'operation');
    } catch {
      deny('DENIED:malformed-request', 'op');
    }
    if (typeof operation !== 'string' || !OPERATIONS.has(operation)) {
      deny('DENIED:unknown-op', 'op');
    }
    if (!hasExactKeys(request, KEYS[operation])) deny('DENIED:malformed-request', 'op');

    const fields = {};
    try {
      for (const key of KEYS[operation]) fields[key] = ownValue(request, key);
    } catch {
      deny('DENIED:malformed-request', 'op');
    }

    if (!isValidId(fields.commandId)) deny('DENIED:malformed-request', 'op');
    if (operation === 'approve') {
      const idOk = (value) =>
        typeof value === 'string' && value.length >= 1 && value.length <= 128 && value.isWellFormed();
      if (
        !idOk(fields.protocolId) ||
        typeof fields.protocolDigest !== 'string' ||
        !DIGEST_RE.test(fields.protocolDigest) ||
        !idOk(fields.taskKey) ||
        typeof fields.command !== 'string' ||
        fields.command.length === 0 ||
        !fields.command.isWellFormed()
      ) {
        deny('DENIED:malformed-request', 'op');
      }
    }
    if (operation === 'reconcile') {
      if (
        !isValidId(fields.runId) ||
        typeof fields.verdict !== 'string' ||
        !VERDICTS.has(fields.verdict) ||
        typeof fields.evidence !== 'string' ||
        !fields.evidence.isWellFormed() ||
        fields.evidence.trim().length === 0 ||
        Buffer.byteLength(fields.evidence, 'utf8') > MAX_EVIDENCE_BYTES
      ) {
        deny('DENIED:malformed-request', 'op');
      }
    }

    stats.calls += 1;

    if (operation === 'approve' && [...fields.command].length > MAX_COMMAND_CODE_POINTS) {
      return { state: 'rejected', code: 'content_too_long' };
    }

    const target = parseEngineUrl(engineUrl);
    if (
      !target ||
      typeof sessionToken !== 'string' ||
      !HEADER_VALUE_RE.test(sessionToken) ||
      typeof workspaceId !== 'string' ||
      !HEADER_VALUE_RE.test(workspaceId)
    ) {
      return UNAVAILABLE;
    }

    let digest = null;
    if (operation === 'approve' || operation === 'reconcile') {
      let detail;
      if (operation === 'approve') {
        digest = commandDigest({
          taskKey: fields.taskKey,
          command: fields.command,
          protocolId: fields.protocolId,
          protocolDigest: fields.protocolDigest,
        });
        detail = [
          `Workspace: ${escapeDialogValue(workspaceId)}`,
          `Command: ${escapeDialogValue(fields.commandId)}`,
          `Protocol: ${escapeDialogValue(fields.protocolId)}`,
          `Task: ${escapeDialogValue(fields.taskKey)}`,
          `Protocol digest: ${escapeDialogValue(fields.protocolDigest)}`,
          `Digest: ${digest}`,
          `Command text: ${escapeDialogValue(fields.command)}`,
        ].join('\n');
      } else {
        detail = [
          `Workspace: ${escapeDialogValue(workspaceId)}`,
          `Command: ${escapeDialogValue(fields.commandId)}`,
          `Run: ${escapeDialogValue(fields.runId)}`,
          `Verdict: ${fields.verdict}`,
          `Evidence: ${escapeDialogValue(fields.evidence)}`,
        ].join('\n');
      }
      let confirmed = false;
      try {
        confirmed =
          (await confirm({
            title: operation === 'approve' ? 'Approve Engine command' : 'Reconcile Engine run',
            message:
              operation === 'approve'
                ? 'Confirm the command shown below.'
                : 'Confirm the reconcile verdict shown below.',
            detail,
          })) === true;
      } catch {
        confirmed = false;
      }
      if (!confirmed) return DECLINED;
    }

    const encodedId = encodeURIComponent(fields.commandId);
    let method;
    let path;
    let body;
    if (operation === 'getRun') {
      method = 'GET';
      path = `/engine/v1/commands/${encodedId}`;
      body = undefined;
    } else if (operation === 'cancel') {
      method = 'POST';
      path = `/engine/v1/commands/${encodedId}/cancel`;
      body = null;
    } else if (operation === 'approve') {
      method = 'POST';
      path = `/engine/v1/commands/${encodedId}/approval`;
      body = JSON.stringify({ approved_digest: digest });
    } else {
      method = 'POST';
      path = `/engine/v1/commands/${encodedId}/reconcile`;
      body = JSON.stringify({
        verdict: fields.verdict,
        evidence: fields.evidence,
        expected_run_id: fields.runId,
      });
    }

    let response;
    try {
      response = await requestEngine({
        host: target.host,
        port: target.port,
        method,
        path,
        body,
        sessionToken,
        workspaceId,
        timeoutMs,
      });
    } catch {
      return operation === 'getRun' ? UNAVAILABLE : INDETERMINATE;
    }
    return operation === 'getRun'
      ? interpretGetRun(response, fields.commandId, sessionToken, workspaceId)
      : interpretMutation(operation, response);
  };

  return { handleInvoke, getStats: () => ({ ...stats }) };
}
