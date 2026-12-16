'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const WORKSPACE_READ_CHANNEL = 'vetaos:workspace-read';
const LOCAL_STORE_CHANNEL = 'vetaos:local-store';
const LEDGER_READ_CHANNEL = 'vetaos:ledger-read';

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
        write: (accountId, draft) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.write', accountId, draft }),
        delete: (accountId) =>
          ipcRenderer.invoke(LOCAL_STORE_CHANNEL, { operation: 'draft.delete', accountId }),
      }),
    }),
    listRuns: (request) => ipcRenderer.invoke(LEDGER_READ_CHANNEL, request),
  }),
);
