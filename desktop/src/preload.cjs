'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const WORKSPACE_READ_CHANNEL = 'vetaos:workspace-read';
const LOCAL_STORE_CHANNEL = 'vetaos:local-store';
const LEDGER_READ_CHANNEL = 'vetaos:ledger-read';
const WORKSHOP_CAPTURE_CHANNEL = 'vetaos:workshop-capture';

function forwardWorkshopCaptureStop(_event, message) {
  if (
    !message ||
    typeof message !== 'object' ||
    message.namespace !== 'workshop.capture' ||
    message.event !== 'stop'
  ) {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent('vetaos:workshop-capture-stop'));
  } catch {
    // CustomEvent dispatch is best effort; postMessage below still carries the stop.
  }
  try {
    window.postMessage({ source: 'vetaos-workshop-capture', event: 'stop' }, '*');
  } catch {
    // Window is going away.
  }
}

ipcRenderer.on(WORKSHOP_CAPTURE_CHANNEL, forwardWorkshopCaptureStop);

contextBridge.exposeInMainWorld(
  'vetaosDesktop',
  Object.freeze({
    listWorkspaces: (request) => ipcRenderer.invoke(WORKSPACE_READ_CHANNEL, request),
    store: Object.freeze({
      cache: Object.freeze({
        read: (accountId) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'cache.read', accountId }),
        write: (accountId, snapshot) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'cache.write', accountId, snapshot }),
      }),
      draft: Object.freeze({
        read: (accountId) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.read', accountId }),
        reserve: (accountId) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.reserve', accountId }),
        write: (accountId, draft) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.write', accountId, draft }),
        writeOwned: (accountId, draft, owner) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, {
            operation: 'draft.writeOwned',
            accountId,
            draft,
            owner,
          }),
        complete: (accountId, owner) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, {
            operation: 'draft.complete',
            accountId,
            owner,
          }),
        delete: (accountId) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.delete', accountId }),
        deleteOwned: (accountId, owner) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, {
            operation: 'draft.deleteOwned',
            accountId,
            owner,
          }),
        cancel: (accountId, owner) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.cancel', accountId, owner }),
      }),
    }),
    workshop: Object.freeze({
      capture: Object.freeze({
        arm: (request) =>
          ipcRenderer.invoke(WORKSHOP_CAPTURE_CHANNEL, {
            namespace: 'workshop.capture',
            operation: 'arm',
            kind: request && typeof request === 'object' ? request.kind : undefined,
          }),
        release: () =>
          ipcRenderer.invoke(WORKSHOP_CAPTURE_CHANNEL, {
            namespace: 'workshop.capture',
            operation: 'release',
          }),
      }),
    }),
    listRuns: (request) => ipcRenderer.invoke(LEDGER_READ_CHANNEL, request),
  }),
);
