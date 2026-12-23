#!/usr/bin/env node
// `veta`: the only way one harness reaches another (dispatch contract section 6).
// One file, no packages. It reads the pass of this run and calls only /agent/v1/* through the run's proxy.
// VETA_PASS_FILE and VETA_URL exist for tests; a run can read its own pass anyway.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const PASS_FILE = '/run/veta/pass';
const PROXY_URL = 'http://proxy:3128';
const MAX_BODY_BYTES = 262144; // the limit of the engine and of the proxy
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;
const MAX_WAIT_SECONDS = 85; // with start-up and the last call, `veta wait` stays under 90 s
const POLL_MS = 2000;
const CALL_MS = 30000;
const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;

const USAGE = `usage:
  veta dispatch <harness> [--kind K] --files P... (--task T | --task-file F) [--minutes M] [--retry-of R]
  veta wait [run...] [--for 90]
  veta result <run> [--patch]
  veta stop <run>
  veta status
`;

class Exit extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const usage = (message) => new Exit(2, `${message}\n${USAGE}`);

export function waitSeconds(asked) {
  return Math.min(asked ?? MAX_WAIT_SECONDS, MAX_WAIT_SECONDS);
}

function readPass() {
  let text = '';
  try {
    text = readFileSync(process.env.VETA_PASS_FILE || PASS_FILE, 'utf8').trim();
  } catch {
    // answered below
  }
  if (!/^[\x21-\x7e]+$/.test(text)) throw new Exit(3, 'refused: pass_invalid: this run has no pass');
  return text;
}

function send(method, route, body, timeoutMs) {
  const pass = readPass();
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
  if (payload && payload.length > MAX_BODY_BYTES) {
    throw new Exit(3, `refused: payload_too_large: the request is over ${MAX_BODY_BYTES} bytes`);
  }
  const headers = { authorization: `Bearer ${pass}` };
  if (method === 'POST') {
    headers['content-type'] = 'application/json';
    headers['content-length'] = payload ? payload.length : 0;
  }
  const url = new URL(`/agent/v1/${route}`, process.env.VETA_URL || PROXY_URL);
  return new Promise((resolve, reject) => {
    const fail = (why) => reject(new Exit(1, `engine not reached: ${why}`));
    // agent: false ignores any proxy variables and uses one connection for one request
    const request = http.request(url, { method, headers, agent: false, signal: AbortSignal.timeout(timeoutMs) });
    request.on('error', (error) => fail(error.code || error.name));
    request.on('response', (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_ANSWER_BYTES) request.destroy(new Error('answer_too_large'));
        else chunks.push(chunk);
      });
      response.on('error', (error) => fail(error.code || error.name));
      response.on('end', () => {
        let data = null;
        try {
          data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          // judged by the status below
        }
        resolve({ status: response.statusCode, data });
      });
    });
    request.end(payload);
  });
}

async function call(method, route, body, timeoutMs = CALL_MS) {
  const { status, data } = await send(method, route, body, timeoutMs);
  if (status >= 200 && status < 300 && data) return data;
  const detail = typeof data?.detail === 'string' ? data.detail.split(readPass()).join('[pass]') : `HTTP ${status}`;
  if (status === 429) throw new Exit(75, `no room now: ${detail}`);
  if (status >= 400 && status < 500) throw new Exit(3, `refused: ${detail}`);
  throw new Exit(1, `engine error ${status}: ${detail}`);
}

function parse(args, options) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw usage(error.message);
  }
}

function runId(value) {
  if (!RUN_ID.test(value ?? '')) throw usage(`not a run id: ${value}`);
  return value;
}

function wholeNumber(value, name) {
  if (value === undefined) return undefined;
  if (!/^[0-9]{1,6}$/.test(value)) throw usage(`${name} needs a whole number`);
  return Number(value);
}

function taskFromFile(file) {
  let bytes;
  try {
    if (statSync(file).size > MAX_BODY_BYTES) throw new Exit(3, 'refused: bad_task: the task file is too large');
    bytes = readFileSync(file);
  } catch (error) {
    if (error instanceof Exit) throw error;
    throw usage(`cannot read ${file}: ${error.code}`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw usage(`${file} is not UTF-8 text`);
  }
}

// `--files a b c` takes every word up to the next option.
function splitFiles(args) {
  const rest = [];
  const files = [];
  let inFiles = false;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (word === '--files') inFiles = true;
    else if (word.startsWith('--')) {
      inFiles = false;
      rest.push(word);
      // a value may itself start with a dash, so keep it with its option
      if (!word.includes('=') && i + 1 < args.length) {
        const value = args[(i += 1)];
        // the task may start with a dash; joined with its option it is not read as one
        if (word === '--task') rest[rest.length - 1] = `${word}=${value}`;
        else rest.push(value);
      }
    } else if (inFiles) files.push(word);
    else rest.push(word);
  }
  return { rest, files };
}

const COMMANDS = {
  async dispatch(args, out) {
    const { rest, files } = splitFiles(args);
    const { values, positionals } = parse(rest, {
      kind: { type: 'string' },
      task: { type: 'string' },
      'task-file': { type: 'string' },
      minutes: { type: 'string' },
      'retry-of': { type: 'string' },
    });
    const file = values['task-file'];
    if (positionals.length !== 1) throw usage('dispatch needs one harness');
    if (files.length === 0) throw usage('dispatch needs --files');
    if ((values.task === undefined) === (file === undefined)) throw usage('dispatch needs --task or --task-file');
    const body = { harness: positionals[0], files, task: file === undefined ? values.task : taskFromFile(file) };
    if (values.kind !== undefined) body.kind = values.kind;
    if (values.minutes !== undefined) body.minutes = wholeNumber(values.minutes, '--minutes');
    if (values['retry-of'] !== undefined) body.retry_of = runId(values['retry-of']);
    const answer = await call('POST', 'dispatch', body);
    out.write(`${answer.run_id}\n`);
    return 0;
  },

  async wait(args, out) {
    const { values, positionals } = parse(args, { for: { type: 'string' } });
    const runs = positionals.map(runId);
    const end = Date.now() + waitSeconds(wholeNumber(values.for, '--for')) * 1000;
    let last = null;
    let failure = null;
    for (;;) {
      try {
        last = await call('POST', 'wait', { runs }, Math.max(1000, Math.min(10000, end - Date.now())));
        failure = null;
        if (last.finished) break;
      } catch (error) {
        if (error.code !== 1) throw error; // refused: asking again will not help
        failure = error;
      }
      const left = end - Date.now();
      if (left <= 0) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, left)));
    }
    if (!last) throw failure;
    for (const run of last.runs) out.write(`${run.run_id} ${run.state}\n`);
    return last.finished ? 0 : 75;
  },

  async result(args, out) {
    const { values, positionals } = parse(args, { patch: { type: 'boolean' } });
    if (positionals.length !== 1) throw usage('result needs one run');
    const run = await call('GET', `runs/${runId(positionals[0])}/result`);
    if (!['succeeded', 'failed', 'cancelled'].includes(run.state)) {
      throw new Exit(4, `run ${run.run_id} has no result: ${run.state}`);
    }
    const text = values.patch ? run.patch : run.report;
    if (typeof text === 'string') out.write(text);
    else {
      const { state, code, patch_sha256 } = run;
      out.write(`${JSON.stringify({ run_id: run.run_id, state, code, patch_sha256 })}\n`);
    }
    return 0;
  },

  async stop(args, out) {
    const { positionals } = parse(args, {});
    if (positionals.length !== 1) throw usage('stop needs one run');
    const answer = await call('POST', `runs/${runId(positionals[0])}/stop`);
    out.write(`${JSON.stringify(answer)}\n`);
    return 0;
  },

  async status(args, out) {
    if (args.length) throw usage('status takes no argument');
    out.write(`${JSON.stringify(await call('GET', 'status'))}\n`);
    return 0;
  },
};

export async function main(argv, out = process.stdout, err = process.stderr) {
  try {
    const [name, ...args] = argv;
    if (!Object.hasOwn(COMMANDS, name ?? '')) throw usage(`unknown command: ${name ?? ''}`);
    return await COMMANDS[name](args, out);
  } catch (error) {
    err.write(`veta: ${error instanceof Exit ? error.message : `failed: ${error.name}`}\n`);
    return error instanceof Exit ? error.code : 1;
  }
}

// Also run when an image links this file as /usr/local/bin/veta.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
