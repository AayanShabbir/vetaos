export const WORKSHOP_PROBE_INSTALL = `(() => {
  const smoke = {
    streams: [],
    gumCalls: 0,
    gumErrors: [],
    fetchCalls: [],
    fetchSpyInstalled: false,
    gumPatched: false,
  };
  window.__vetaosWorkshopSmoke = smoke;
  const mediaDevices = navigator.mediaDevices;
  const original = mediaDevices && typeof mediaDevices.getUserMedia === 'function'
    ? mediaDevices.getUserMedia.bind(mediaDevices)
    : null;
  window.__vetaosWorkshopSmokeOriginalGum = original;
  if (original) {
    const wrapped = async (constraints) => {
      smoke.gumCalls += 1;
      try {
        const stream = await original(constraints);
        const tracks = stream.getTracks();
        smoke.streams.push({ constraints: JSON.stringify(constraints), stream, tracks });
        return stream;
      } catch (error) {
        smoke.gumErrors.push({
          name: error && error.name ? String(error.name) : null,
          message: String(error && error.message ? error.message : error),
        });
        throw error;
      }
    };
    try {
      Object.defineProperty(mediaDevices, 'getUserMedia', { value: wrapped, configurable: true });
      smoke.gumPatched = mediaDevices.getUserMedia === wrapped;
    } catch (error) {
      smoke.gumPatchError = String(error && error.message ? error.message : error);
    }
    if (!smoke.gumPatched) {
      try {
        const proto = Object.getPrototypeOf(mediaDevices);
        Object.defineProperty(proto, 'getUserMedia', { value: wrapped, configurable: true });
        smoke.gumPatched = mediaDevices.getUserMedia === wrapped;
      } catch (error) {
        smoke.gumPatchError = String(error && error.message ? error.message : error);
      }
    }
  }
  smoke.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  smoke.current = () => {
    const capture = document.querySelector('[data-testid="workshop-capture"]');
    const ptt = document.querySelector('[data-testid="workshop-ptt"]');
    return {
      captureState: capture ? capture.getAttribute('data-capture-state') : null,
      pttState: ptt ? ptt.getAttribute('data-ptt-state') : null,
      liveIndicator: Boolean(document.querySelector('[data-testid="workshop-live-indicator"]')),
      surface: Boolean(document.querySelector('[data-testid="workshop-surface"]')),
      goLive: Boolean(smoke.findButton('Go live')),
      stop: Boolean(smoke.findButton('Stop')),
      close: Boolean(smoke.findButton('Close Workshop')),
      pttPad: Boolean(document.querySelector('[data-ptt-pad="true"]')),
    };
  };
  smoke.normalize = (text) => String(text || '').replace(/\\s+/g, ' ').trim();
  smoke.findButton = (label) => Array.from(document.querySelectorAll('button')).find((button) => smoke.normalize(button.textContent) === label) || null;
  smoke.waitFor = async (predicate, label, timeoutMs) => {
    const deadline = Date.now() + (timeoutMs || 10000);
    while (Date.now() < deadline) {
      try {
        const value = predicate();
        if (value) return value;
      } catch (error) {
        // Keep polling until the deadline.
      }
      await smoke.sleep(50);
    }
    throw new Error('workshop smoke wait timed out: ' + label + ' state=' + JSON.stringify(smoke.current()));
  };
  smoke.trackStates = (index) => {
    const entry = index === undefined ? smoke.streams[smoke.streams.length - 1] : smoke.streams[index];
    return entry ? entry.tracks.map((track) => ({ kind: track.kind, readyState: track.readyState })) : [];
  };
  smoke.entryStates = (index) => {
    const entry = smoke.streams[index];
    return entry ? entry.tracks.map((track) => ({ kind: track.kind, readyState: track.readyState })) : [];
  };
  smoke.liveTrackCount = () => smoke.streams.reduce(
    (count, entry) => count + entry.tracks.filter((track) => track.readyState !== 'ended').length,
    0,
  );
  smoke.domReady = () => Boolean(document.querySelector('[data-testid="workshop-pinned-project"]'));
  smoke.openLiveResting = async () => {
    const trigger = document.querySelector('[data-testid="workshop-pinned-project"]');
    if (!trigger) throw new Error('missing workshop pinned project');
    trigger.click();
    await smoke.waitFor(() => smoke.current().surface, 'workshop surface opens');
    // Opening and reopening rest on the shipped Example view; enter Live view explicitly.
    await smoke.waitFor(
      () => document.querySelector('[data-testid="workshop-view-live"]'),
      'workshop example view with live switch',
    );
    if (document.querySelector('[data-testid="workshop-capture"]')) {
      throw new Error('workshop live capture visible before Example resting state');
    }
    document.querySelector('[data-testid="workshop-view-live"]').click();
    await smoke.waitFor(() => smoke.current().captureState === 'off', 'workshop starts off');
  };
  return true;
})()`;

export const WORKSHOP_PHASE_BOOT = `(async () => {
  const smoke = window.__vetaosWorkshopSmoke;
  await smoke.waitFor(() => smoke.domReady(), 'life workshop mount', 15000);
  const out = { gumPatched: smoke.gumPatched };
  let beforeArmError = null;
  try {
    await window.__vetaosWorkshopSmokeOriginalGum({ video: true, audio: false });
  } catch (error) {
    beforeArmError = {
      name: error && error.name ? String(error.name) : null,
      message: String(error && error.message ? error.message : error),
    };
  }
  out.beforeArmError = beforeArmError;
  out.beforeArmStreams = smoke.streams.length;
  out.armResult = await window.vetaosDesktop.workshop.capture.arm({ kind: 'camera' });
  const nonMedia = {};
  for (const name of ['geolocation', 'notifications', 'clipboard-read']) {
    try {
      const status = await navigator.permissions.query({ name });
      nonMedia[name] = status.state;
    } catch (error) {
      nonMedia[name] = 'error:' + (error && error.name ? String(error.name) : 'unknown');
    }
  }
  out.nonMediaAfterArm = nonMedia;
  out.directRelease = await window.vetaosDesktop.workshop.capture.release();
  await smoke.openLiveResting();
  out.initial = smoke.current();
  out.gumCalls = smoke.gumCalls;
  out.gumErrors = smoke.gumErrors.slice();
  return out;
})()`;

export const WORKSHOP_PHASE_GO_LIVE = `(async () => {
  const smoke = window.__vetaosWorkshopSmoke;
  const goLive = smoke.findButton('Go live');
  if (!goLive) throw new Error('missing Go live control');
  goLive.click();
  await smoke.waitFor(() => smoke.current().liveIndicator && smoke.current().captureState === 'live', 'camera live indicator');
  await smoke.waitFor(() => smoke.streams.length > 0 && smoke.trackStates().some((track) => track.readyState === 'live'), 'live camera track');
  return {
    state: smoke.current(),
    gumCalls: smoke.gumCalls,
    gumErrors: smoke.gumErrors.slice(),
    streams: smoke.streams.length,
    latestConstraints: smoke.streams[smoke.streams.length - 1].constraints,
    latestTracks: smoke.trackStates(),
    liveTracks: smoke.liveTrackCount(),
  };
})()`;

export const WORKSHOP_PHASE_STOP = `(async () => {
  const smoke = window.__vetaosWorkshopSmoke;
  const stopButton = smoke.findButton('Stop');
  if (!stopButton) throw new Error('missing Stop control');
  const beforeIndex = smoke.streams.length - 1;
  stopButton.click();
  const indicatorGoneImmediately = !document.querySelector('[data-testid="workshop-live-indicator"]');
  const atNextFrame = await new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve({
        indicatorGone: !document.querySelector('[data-testid="workshop-live-indicator"]'),
        tracks: smoke.entryStates(beforeIndex),
      });
    });
  });
  const indicatorGoneNextFrame = atNextFrame.indicatorGone;
  const tracksAtNextFrame = atNextFrame.tracks;
  await smoke.waitFor(() => smoke.liveTrackCount() === 0, 'all tracks stop on Stop');
  return {
    indicatorGoneImmediately,
    indicatorGoneNextFrame,
    tracksEndedAtNextFrame: tracksAtNextFrame.length > 0 && tracksAtNextFrame.every((track) => track.readyState === 'ended'),
    state: smoke.current(),
    stoppedTracks: smoke.entryStates(beforeIndex),
    liveTracks: smoke.liveTrackCount(),
    gumCalls: smoke.gumCalls,
  };
})()`;

export const WORKSHOP_PHASE_CHECK = `(() => {
  const smoke = window.__vetaosWorkshopSmoke;
  return {
    state: smoke.current(),
    liveTracks: smoke.liveTrackCount(),
    latestTracks: smoke.trackStates(),
    streams: smoke.streams.length,
    gumCalls: smoke.gumCalls,
    gumErrors: smoke.gumErrors.slice(),
  };
})()`;

export const WORKSHOP_PHASE_CLOSE_AND_PAGEHIDE = `(async () => {
  const smoke = window.__vetaosWorkshopSmoke;
  const out = {};
  let goLive = smoke.findButton('Go live');
  if (!goLive) throw new Error('missing Go live before close check');
  goLive.click();
  await smoke.waitFor(() => smoke.current().liveIndicator && smoke.current().captureState === 'live', 'live before close');
  await smoke.waitFor(() => smoke.liveTrackCount() > 0, 'live tracks before close');
  const closeButton = smoke.findButton('Close Workshop');
  if (!closeButton) throw new Error('missing Close Workshop control');
  closeButton.click();
  await smoke.waitFor(() => !smoke.current().surface, 'surface closes');
  await smoke.waitFor(() => smoke.liveTrackCount() === 0, 'zero live tracks after close');
  out.closeSurface = {
    liveTracks: smoke.liveTrackCount(),
    latestTracks: smoke.trackStates(),
    state: smoke.current(),
  };
  await smoke.openLiveResting();
  goLive = smoke.findButton('Go live');
  if (!goLive) throw new Error('missing Go live before window close check');
  goLive.click();
  await smoke.waitFor(() => smoke.current().liveIndicator && smoke.current().captureState === 'live', 'live before window close');
  window.dispatchEvent(new Event('pagehide'));
  window.dispatchEvent(new Event('beforeunload'));
  await smoke.waitFor(() => smoke.liveTrackCount() === 0, 'zero live tracks after window close');
  // Poll at most 2 s for the resting state React commits after window close; tracks stay asserted unconditionally.
  await smoke.waitFor(() => smoke.current().captureState === 'off', 'resting after window close', 2000);
  out.windowClose = {
    liveTracks: smoke.liveTrackCount(),
    latestTracks: smoke.trackStates(),
    state: smoke.current(),
  };
  return out;
})()`;

export const WORKSHOP_PHASE_PTT = `(async () => {
  const smoke = window.__vetaosWorkshopSmoke;
  if (!smoke.fetchSpyInstalled) {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (...args) => {
      const input = args[0];
      const init = args[1];
      const url = typeof input === 'string' ? input : input && input.url ? String(input.url) : String(input);
      const method = (init && init.method ? String(init.method) : input && input.method ? String(input.method) : 'GET').toUpperCase();
      smoke.fetchCalls.push({ url, method });
      return originalFetch(...args);
    };
    smoke.fetchSpyInstalled = true;
  }
  smoke.fetchCalls.length = 0;
  const beforeStreams = smoke.streams.length;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
  await smoke.waitFor(() => smoke.current().pttState === 'holding', 'ptt holding');
  await smoke.waitFor(() => smoke.streams.length > beforeStreams && smoke.trackStates().some((track) => track.kind === 'audio' && track.readyState === 'live'), 'live microphone track');
  await smoke.sleep(120);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
  await smoke.waitFor(() => smoke.current().pttState === 'draft' && Boolean(document.querySelector('[data-testid="ptt-draft"]')), 'ptt draft shown');
  const draftElement = document.querySelector('[data-testid="ptt-draft"]');
  const stored = await window.vetaosDesktop.store.draft.read('owner');
  return {
    state: smoke.current(),
    draftText: draftElement ? smoke.normalize(draftElement.textContent) : null,
    draftButtons: draftElement ? Array.from(draftElement.querySelectorAll('button')).map((button) => smoke.normalize(button.textContent)) : [],
    latestConstraints: smoke.streams[smoke.streams.length - 1].constraints,
    latestTracks: smoke.trackStates(),
    liveTracks: smoke.liveTrackCount(),
    fetchCalls: smoke.fetchCalls.slice(),
    storedDraft: {
      state: stored && stored.state ? stored.state : null,
      workspace_id: stored && stored.draft ? stored.draft.workspace_id : null,
      title: stored && stored.draft ? stored.draft.title : null,
      body: stored && stored.draft ? stored.draft.body : null,
    },
    gumCalls: smoke.gumCalls,
    gumErrors: smoke.gumErrors.slice(),
  };
})()`;
