import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAPTURE_GRANT_TTL_MS,
  createWorkshopCaptureService,
  WORKSHOP_CAPTURE_NAMESPACE,
} from '../src/workshopCaptureService.mjs';

const TRUSTED_ORIGIN = 'http://127.0.0.1:59003';
const FIXED_NOW = Date.parse('2026-12-16T12:00:00.000Z');

function makeService(nowRef = { now: FIXED_NOW }) {
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createWorkshopCaptureService({
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now: () => nowRef.now,
  });
  return { service, trustedFrame, trustedEvent: { senderFrame: trustedFrame } };
}

function armRequest(kind) {
  return { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'arm', kind };
}

function releaseRequest() {
  return { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'release' };
}

function mediaRequest(kind) {
  return {
    permission: 'media',
    details: {
      mediaTypes: [kind === 'camera' ? 'video' : 'audio'],
      requestingUrl: `${TRUSTED_ORIGIN}/`,
    },
  };
}

test('workshop.capture allowlist accepts exactly arm and release from the trusted frame', async () => {
  const { service, trustedEvent } = makeService();
  const armed = await service.handleInvoke(trustedEvent, armRequest('camera'));
  assert.deepEqual(armed, {
    armed: true,
    kind: 'camera',
    expiresAt: FIXED_NOW + CAPTURE_GRANT_TTL_MS,
  });
  assert.equal(service.isArmed(), true);
  const released = await service.handleInvoke(trustedEvent, releaseRequest());
  assert.deepEqual(released, { released: true, wasArmed: true });
  assert.equal(service.isArmed(), false);
  assert.equal(service.getStats().arms, 1);
  assert.deepEqual(service.getStats().armsByKind, { camera: 1, microphone: 0 });
  assert.equal(service.getStats().releases, 1);
});

test('workshop.capture denies untrusted senders and foreign frame URLs before arming', async () => {
  const { service } = makeService();
  const foreignFrame = { url: 'https://evil.example/' };
  await assert.rejects(
    service.handleInvoke({ senderFrame: foreignFrame }, armRequest('camera')),
    /DENIED:untrusted-sender/,
  );
  const trustedOriginFrame = { url: `${TRUSTED_ORIGIN}/app` };
  const urlMismatch = createWorkshopCaptureService({
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedOriginFrame,
    now: () => FIXED_NOW,
  });
  await assert.rejects(
    urlMismatch.handleInvoke(
      { senderFrame: { url: `${TRUSTED_ORIGIN}.evil.example/` } },
      armRequest('camera'),
    ),
    /DENIED:untrusted-sender/,
  );
  await assert.rejects(service.handleInvoke(null, releaseRequest()), /DENIED:untrusted-sender/);
  assert.equal(service.getStats().deniedSenders, 2);
  assert.equal(service.isArmed(), false);
});

test('unknown namespace or operation is DENIED:unknown-op; malformed shapes are denied', async () => {
  const { service, trustedEvent } = makeService();
  const unknown = [
    { namespace: 'workshop.capture', operation: 'stream' },
    { namespace: 'workshop.capture', operation: 'capture' },
    { namespace: 'store', operation: 'draft.read' },
    { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: '' },
    { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 42 },
  ];
  for (const request of unknown) {
    await assert.rejects(
      service.handleInvoke(trustedEvent, request),
      /DENIED:unknown-op/,
    );
  }
  const malformed = [
    null,
    'workshop.capture',
    {},
    { namespace: WORKSHOP_CAPTURE_NAMESPACE },
    { operation: 'arm', kind: 'camera' },
    { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'arm' },
    { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'arm', kind: 'screen' },
    { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'arm', kind: 'camera', extra: true },
    { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'release', kind: 'camera' },
    (() => {
      const obj = { namespace: WORKSHOP_CAPTURE_NAMESPACE, operation: 'release' };
      Object.defineProperty(obj, 'hidden', { value: true, enumerable: false });
      return obj;
    })(),
  ];
  for (const request of malformed) {
    await assert.rejects(
      service.handleInvoke(trustedEvent, request),
      /DENIED:malformed-request/,
    );
  }
  assert.equal(service.getStats().deniedOps, unknown.length);
  assert.equal(service.getStats().deniedMalformed, malformed.length);
  assert.equal(service.isArmed(), false);
});

test('media permission is denied before arm for every kind and non-media stays denied after arm', async () => {
  const { service, trustedEvent } = makeService();
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('camera')), false);
  assert.equal(service.allowMediaPermissionCheck(mediaRequest('camera')), false);
  for (const permission of ['geolocation', 'notifications', 'clipboard-read']) {
    assert.equal(
      service.allowMediaPermissionRequest({ permission, details: { requestingUrl: TRUSTED_ORIGIN } }),
      false,
    );
    assert.equal(
      service.allowMediaPermissionCheck({ permission, requestingOrigin: TRUSTED_ORIGIN }),
      false,
    );
  }
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  for (const permission of ['geolocation', 'notifications', 'clipboard-read']) {
    assert.equal(
      service.allowMediaPermissionRequest({ permission, details: { requestingUrl: TRUSTED_ORIGIN } }),
      false,
    );
    assert.equal(
      service.allowMediaPermissionCheck({ permission, requestingOrigin: TRUSTED_ORIGIN }),
      false,
    );
  }
  assert.equal(service.getStats().deniedNonMedia, 12);
  assert.equal(service.isArmed(), true);
});

test('armed camera grants one matching mediaType from trusted origin, then consumed (one-shot)', async () => {
  const { service, trustedEvent } = makeService();
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  assert.equal(service.allowMediaPermissionCheck(mediaRequest('camera')), true);
  assert.equal(service.isArmed(), false);
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('camera')), false);
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('camera')), true);
  assert.equal(service.isArmed(), false);
  assert.equal(service.allowMediaPermissionCheck(mediaRequest('camera')), false);
  assert.equal(service.getStats().grants, 2);
  assert.equal(service.getStats().armsByKind.camera, 2);
});

test('arm kind and mediaTypes must match; wrong kind, mixed types and foreign origin stay denied', async () => {
  const { service, trustedEvent } = makeService();
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('microphone')), false);
  assert.equal(
    service.allowMediaPermissionRequest({
      permission: 'media',
      details: { mediaTypes: ['audio', 'video'], requestingUrl: `${TRUSTED_ORIGIN}/` },
    }),
    false,
  );
  assert.equal(
    service.allowMediaPermissionRequest({
      permission: 'media',
      details: { mediaTypes: ['video'], requestingUrl: 'https://evil.example/' },
    }),
    false,
  );
  assert.equal(
    service.allowMediaPermissionRequest({
      permission: 'media',
      details: { requestingUrl: `${TRUSTED_ORIGIN}/` },
    }),
    false,
  );
  assert.equal(service.isArmed(), true);
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('camera')), true);

  await service.handleInvoke(trustedEvent, armRequest('microphone'));
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('camera')), false);
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('microphone')), true);
  assert.equal(service.isArmed(), false);
});

test('permission check without a known matching kind is denied and leaves the grant armed', async () => {
  const { service, trustedEvent } = makeService();
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  const deniedChecks = [
    { permission: 'media', requestingOrigin: `${TRUSTED_ORIGIN}/`, details: { requestingUrl: `${TRUSTED_ORIGIN}/` } },
    {
      permission: 'media',
      requestingOrigin: `${TRUSTED_ORIGIN}/`,
      details: { mediaTypes: ['screen'], requestingUrl: `${TRUSTED_ORIGIN}/` },
    },
    {
      permission: 'media',
      requestingOrigin: `${TRUSTED_ORIGIN}/`,
      details: { mediaType: 'audio', requestingUrl: `${TRUSTED_ORIGIN}/` },
    },
  ];
  for (const args of deniedChecks) {
    assert.equal(service.allowMediaPermissionCheck(args), false);
    assert.equal(service.isArmed(), true);
  }
  assert.equal(service.allowMediaPermissionCheck(mediaRequest('camera')), true);
  assert.equal(service.isArmed(), false);
});

test('grant expires at the 10 s boundary and release disarms immediately', async () => {
  const nowRef = { now: FIXED_NOW };
  const { service, trustedEvent } = makeService(nowRef);
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  nowRef.now = FIXED_NOW + CAPTURE_GRANT_TTL_MS - 1;
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('camera')), true);
  nowRef.now = FIXED_NOW + 50_000;
  await service.handleInvoke(trustedEvent, armRequest('camera'));
  nowRef.now = FIXED_NOW + 50_000 + CAPTURE_GRANT_TTL_MS;
  assert.equal(service.allowMediaPermissionCheck(mediaRequest('camera')), false);
  assert.equal(service.getStats().expired, 1);
  assert.equal(service.isArmed(), false);

  nowRef.now = FIXED_NOW + 100_000;
  await service.handleInvoke(trustedEvent, armRequest('microphone'));
  assert.equal(service.isArmed(), true);
  assert.deepEqual(service.release(), { released: true, wasArmed: true });
  assert.equal(service.allowMediaPermissionRequest(mediaRequest('microphone')), false);
  assert.equal(service.isArmed(), false);
});

test('service construction rejects missing or non-loopback trusted origins', () => {
  assert.throws(
    () => createWorkshopCaptureService({ getTrustedFrame: () => ({ url: TRUSTED_ORIGIN }) }),
    /trustedOrigin/,
  );
  assert.throws(
    () =>
      createWorkshopCaptureService({
        trustedOrigin: 'https://evil.example',
        getTrustedFrame: () => ({ url: 'https://evil.example/' }),
      }),
    /loopback/,
  );
  assert.throws(
    () => createWorkshopCaptureService({ trustedOrigin: TRUSTED_ORIGIN }),
    /getTrustedFrame/,
  );
});
