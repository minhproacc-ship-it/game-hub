'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Safe bridge between the UI (renderer) and the main process.
 * The renderer has no direct Node.js access (contextIsolation is on);
 * everything goes through these explicit messages.
 */
contextBridge.exposeInMainWorld('hub', {
  getGames: () => ipcRenderer.invoke('get-games'),
  saveGame: (game) => ipcRenderer.invoke('save-game', game),
  deleteGame: (id) => ipcRenderer.invoke('delete-game', id),
  launchGame: (id) => ipcRenderer.invoke('launch-game', id),
  launchGameAdmin: (id) => ipcRenderer.invoke('launch-game-admin', id),
  getRunningIds: () => ipcRenderer.invoke('get-running'),
  pickExe: () => ipcRenderer.invoke('pick-exe'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  pickCover: () => ipcRenderer.invoke('pick-cover'),
  scanFolder: () => ipcRenderer.invoke('scan-folder'),
  batchAdd: (paths) => ipcRenderer.invoke('batch-add', paths),
  showInExplorer: (id) => ipcRenderer.invoke('show-in-explorer', id),
  onGamesUpdated: (cb) => {
    ipcRenderer.on('games-updated', (_event, games) => cb(games));
  },
  onLaunchError: (cb) => {
    ipcRenderer.on('launch-error', (_event, info) => cb(info));
  },
});
