export const WORKSHOP_CAPTURE_CHANNEL = 'vetaos:workshop-capture';
export const WORKSHOP_CAPTURE_NAMESPACE = 'workshop.capture';
export const CAPTURE_GRANT_TTL_MS = 10_000;
export const CAPTURE_KINDS = Object.freeze(['camera', 'microphone']);
export const ALLOWED_OPERATIONS = Object.freeze(['arm', 'release']);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function denyError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function isPlainObject(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.getOwnPropertySymbols(value).length === 0
  );
}

function hasOwnDataKey(obj, key) {
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  return Boolean(desc && desc.enumerable && 'value' in desc);
}

function hasExactKeys(obj, allowed) {
  const names = Object.getOwnPropertyNames(obj);
  if (names.length !== allowed.length) return false;
  for (const key of allowed) {
    if (!names.includes(key)) return false;
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || !desc.enumerable || !('value' in desc)) return false;
  }
  return true;
}

function ownValue(obj, key) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) throw new Error('malformed');
  return obj[key];
}

function sameOrigin(urlString, expectedOrigin) {
  if (typeof urlString !== 'string') return false;
  try {
    return new URL(urlString).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function originFrom(urlStrings) {
  for (const candidate of urlStrings) {
    if (typeof candidate !== 'string' || candidate === '') continue;
    try {
      return new URL(candidate).origin;
    } catch {
      // Keep trying the next candidate.
    }
  }
  return null;
}

function mediaTypesOf(details) {
  if (!details || typeof details !== 'object') return [];
  if (Array.isArray(details.mediaTypes)) {
    return details.mediaTypes.filter((item) => typeof item === 'string');
  }
  if (typeof details.mediaType === 'string') return [details.mediaType];
  return [];
}

function mediaTypesMatch(kind, types) {
  if (types.length === 0) return false;
  const wantsVideo = kind === 'camera';
  const hasVideo = types.includes('video');
  const hasAudio = types.includes('audio');
  return wantsVideo ? hasVideo && !hasAudio : hasAudio && !hasVideo;
}

export function createWorkshopCaptureService({
  trustedOrigin,
  getTrustedFrame,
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
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const expectedOrigin = parsedOrigin.origin;
  let grant = null;
  const stats = {
    arms: 0,
    armsByKind: { camera: 0, microphone: 0 },
    releases: 0,
    grants: 0,
    expired: 0,
    deniedOps: 0,
    deniedSenders: 0,
    deniedMalformed: 0,
    deniedPermissions: 0,
    deniedNonMedia: 0,
    lastDenial: null,
  };

  const deny = (code, kind) => {
    stats.lastDenial = code;
    if (kind === 'sender') stats.deniedSenders += 1;
    else if (kind === 'op') stats.deniedOps += 1;
    else if (kind === 'permission') stats.deniedPermissions += 1;
    else stats.deniedMalformed += 1;
    throw denyError(code);
  };

  const activeGrant = () => {
    if (!grant) return null;
    if (now() >= grant.expiresAt) {
      grant = null;
      stats.expired += 1;
      return null;
    }
    return grant;
  };

  const handleInvoke = async (event, request) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame || !sameOrigin(frame.url, expectedOrigin)) {
      deny('DENIED:untrusted-sender', 'sender');
    }
    if (
      !isPlainObject(request) ||
      !hasOwnDataKey(request, 'namespace') ||
      !hasOwnDataKey(request, 'operation')
    ) {
      deny('DENIED:malformed-request');
    }
    const namespace = ownValue(request, 'namespace');
    const operation = ownValue(request, 'operation');
    if (
      typeof namespace !== 'string' ||
      namespace !== WORKSHOP_CAPTURE_NAMESPACE ||
      typeof operation !== 'string' ||
      !ALLOWED_OPERATIONS.includes(operation)
    ) {
      deny('DENIED:unknown-op', 'op');
    }
    if (operation === 'release') {
      if (!hasExactKeys(request, ['namespace', 'operation'])) deny('DENIED:malformed-request');
      const wasArmed = grant !== null;
      grant = null;
      stats.releases += 1;
      return { released: true, wasArmed };
    }
    if (!hasExactKeys(request, ['namespace', 'operation', 'kind'])) deny('DENIED:malformed-request');
    const kind = ownValue(request, 'kind');
    if (typeof kind !== 'string' || !CAPTURE_KINDS.includes(kind)) {
      deny('DENIED:malformed-request');
    }
    grant = { kind, expiresAt: now() + CAPTURE_GRANT_TTL_MS };
    stats.arms += 1;
    stats.armsByKind[kind] += 1;
    return { armed: true, kind, expiresAt: grant.expiresAt };
  };

  const allowMediaPermissionRequest = ({ webContents, permission, details } = {}) => {
    if (permission !== 'media') {
      stats.deniedNonMedia += 1;
      stats.deniedPermissions += 1;
      return false;
    }
    const active = activeGrant();
    if (!active) {
      stats.deniedPermissions += 1;
      return false;
    }
    const origin = originFrom([
      details?.requestingUrl,
      details?.securityOrigin,
      webContents?.getURL?.(),
    ]);
    if (origin !== expectedOrigin) {
      stats.deniedPermissions += 1;
      return false;
    }
    const types = mediaTypesOf(details);
    if (!mediaTypesMatch(active.kind, types)) {
      stats.deniedPermissions += 1;
      return false;
    }
    // One-shot: the first matching media grant consumes the arm.
    grant = null;
    stats.grants += 1;
    return true;
  };

  const allowMediaPermissionCheck = ({
    webContents,
    permission,
    requestingOrigin,
    details,
  } = {}) => {
    if (permission !== 'media') {
      stats.deniedNonMedia += 1;
      stats.deniedPermissions += 1;
      return false;
    }
    const active = activeGrant();
    if (!active) {
      stats.deniedPermissions += 1;
      return false;
    }
    const origin = originFrom([
      requestingOrigin,
      details?.requestingUrl,
      details?.securityOrigin,
      webContents?.getURL?.(),
    ]);
    if (origin !== expectedOrigin) {
      stats.deniedPermissions += 1;
      return false;
    }
    const types = mediaTypesOf(details);
    // Some Chromium permission checks omit media types; the request handler enforces them.
    if (types.length > 0 && !mediaTypesMatch(active.kind, types)) {
      stats.deniedPermissions += 1;
      return false;
    }
    // Electron skips the request handler when the check grants, so consume here too.
    grant = null;
    stats.grants += 1;
    return true;
  };

  return {
    handleInvoke,
    allowMediaPermissionRequest,
    allowMediaPermissionCheck,
    release: () => {
      const wasArmed = grant !== null;
      grant = null;
      return { released: true, wasArmed };
    },
    isArmed: () => activeGrant() !== null,
    getStats: () => ({ ...stats, armsByKind: { ...stats.armsByKind } }),
  };
}
