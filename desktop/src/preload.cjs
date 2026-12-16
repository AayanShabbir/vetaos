'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const WORKSPACE_READ_CHANNEL = 'vetaos:workspace-read';

contextBridge.exposeInMainWorld(
  'vetaosDesktop',
  Object.freeze({
    listWorkspaces: (request) => ipcRenderer.invoke(WORKSPACE_READ_CHANNEL, request),
  }),
);
