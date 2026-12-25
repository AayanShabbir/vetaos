'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const WORKSPACE_READ_CHANNEL = 'vetaos:workspace-read';
const LOCAL_STORE_CHANNEL = 'vetaos:local-store';
const LEDGER_READ_CHANNEL = 'vetaos:ledger-read';
const ENGINE_COMMAND_CHANNEL = 'vetaos:engine-command';
const ENGINE_REQUEST_CHANNEL = 'vetaos:engine-request';
const WORKSHOP_CAPTURE_CHANNEL = 'vetaos:workshop-capture';
const MACHINE_READ_CHANNEL = 'vetaos:machine-read';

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
    machine: () => ipcRenderer.invoke(MACHINE_READ_CHANNEL),
    engine: Object.freeze({
      getRun: (commandId) => ipcRenderer.invoke(ENGINE_COMMAND_CHANNEL, { operation: 'getRun', commandId }),
      cancel: (commandId) => ipcRenderer.invoke(ENGINE_COMMAND_CHANNEL, { operation: 'cancel', commandId }),
      approve: (request) =>
        ipcRenderer.invoke(ENGINE_COMMAND_CHANNEL, {
          operation: 'approve',
          commandId: request && typeof request === 'object' ? request.commandId : undefined,
          protocolId: request && typeof request === 'object' ? request.protocolId : undefined,
          protocolDigest: request && typeof request === 'object' ? request.protocolDigest : undefined,
          taskKey: request && typeof request === 'object' ? request.taskKey : undefined,
          command: request && typeof request === 'object' ? request.command : undefined,
        }),
      reconcile: (request) =>
        ipcRenderer.invoke(ENGINE_COMMAND_CHANNEL, {
          operation: 'reconcile',
          commandId: request && typeof request === 'object' ? request.commandId : undefined,
          runId: request && typeof request === 'object' ? request.runId : undefined,
          verdict: request && typeof request === 'object' ? request.verdict : undefined,
          evidence: request && typeof request === 'object' ? request.evidence : undefined,
        }),
    }),
    dispatch: Object.freeze({
      create: (request) =>
        ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, {
          operation: 'create',
          goal: request && typeof request === 'object' ? request.goal : undefined,
          kind: request && typeof request === 'object' ? request.kind : undefined,
          repo: request && typeof request === 'object' ? request.repo : undefined,
          baseSha: request && typeof request === 'object' ? request.baseSha : undefined,
          leadHarness: request && typeof request === 'object' ? request.leadHarness : undefined,
          harnesses: request && typeof request === 'object' ? request.harnesses : undefined,
          paths: request && typeof request === 'object' ? request.paths : undefined,
          maxRuns: request && typeof request === 'object' ? request.maxRuns : undefined,
          maxMinutes: request && typeof request === 'object' ? request.maxMinutes : undefined,
        }),
      list: (before) => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'list', before }),
      read: (requestId) => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'read', requestId }),
      result: (requestId) => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'result', requestId }),
      approve: (requestId, digest) =>
        ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'approve', requestId, digest }),
      watch: (requestId, after) =>
        ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'watch', requestId, after }),
      stopBranch: (runId) => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'stopBranch', runId }),
      stopRequest: (requestId) =>
        ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'stopRequest', requestId }),
      stopAll: () => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'stopAll' }),
      tools: () => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'tools' }),
      usage: (days) => ipcRenderer.invoke(ENGINE_REQUEST_CHANNEL, { operation: 'usage', days }),
    }),
  }),
);
