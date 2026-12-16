const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const HOST_PATH_RE = /\/(?:Users|home|root)\/[^\s"'<>]+/g;
const WINDOWS_PATH_RE = /\b[A-Za-z]:\\Users\\[^\s"'<>]+/g;

export function redactLogLine(line, titles = []) {
  let out = String(line);
  out = out.replace(BEARER_RE, 'Bearer [REDACTED]');
  for (const title of titles) {
    if (typeof title === 'string' && title.length > 0) {
      out = out.split(title).join('[REDACTED]');
    }
  }
  out = out.replace(HOST_PATH_RE, '[REDACTED_PATH]');
  out = out.replace(WINDOWS_PATH_RE, '[REDACTED_PATH]');
  return out;
}

export function createLogger({ stream = process.stderr, titles = [], version = '0.1.0' } = {}) {
  const redacted = (text) => redactLogLine(text, titles);
  return {
    log: (message) => {
      stream.write(redacted(String(message)) + '\n');
    },
    error: ({ phase = 'runtime', error_class = 'Error', command_id = null } = {}) => {
      const bounded = {
        version,
        phase: String(phase),
        error_class: String(error_class),
        command_id: command_id === null ? null : String(command_id),
      };
      stream.write(redacted(JSON.stringify(bounded)) + '\n');
    },
  };
}
