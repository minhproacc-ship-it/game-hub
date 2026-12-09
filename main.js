'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { parseArgs, walkDirForExe } = require('./lib/utils');

let mainWindow = null;
let store = { games: [] };
const running = new Map(); // gameId -> { child, startedAt }

// ---------------------------------------------------------------------------
// Storage (games.json lives in the OS app-data folder, not in the repo)
// ---------------------------------------------------------------------------

function dataFile() {
  return path.join(app.getPath('userData'), 'games.json');
}

function coversDir() {
  return path.join(app.getPath('userData'), 'covers');
}

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    if (parsed && Array.isArray(parsed.games)) store = parsed;
  } catch (err) {
    store = { games: [] };
  }
}

function saveStore() {
  try {
    fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
    fs.writeFileSync(dataFile(), JSON.stringify(store, null, 2));
  } catch (err) {
    console.error('Could not save games.json:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Turn an absolute local path (Windows or POSIX) into a file:// URL the UI can load. */
function fileUrlFor(p) {
  if (!p) return '';
  if (/^(https?:|data:)/i.test(p)) return p;
  let normalized = String(p).replace(/\\/g, '/');
  if (!normalized.startsWith('/')) normalized = '/' + normalized;
  return 'file://' + encodeURI(normalized);
}

function publicGame(game) {
  return { ...game, coverUrl: game.cover ? fileUrlFor(game.cover) : '' };
}

function publicGames() {
  return store.games.map(publicGame);
}

function broadcast() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('games-updated', publicGames());
  }
}

function findGame(id) {
  return store.games.find((g) => g.id === id) || null;
}

/** Avoid two games with the exact same display name. */
function uniqueName(base) {
  const taken = new Set(store.games.map((g) => g.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has((base + ' (' + n + ')').toLowerCase())) n++;
  return base + ' (' + n + ')';
}

// ---------------------------------------------------------------------------
// Launching games + playtime tracking
// ---------------------------------------------------------------------------

function launchGameById(id) {
  const game = findGame(id);
  if (!game) return { ok: false, error: 'Game not found.' };
  if (running.has(id)) return { ok: true, alreadyRunning: true };

  const exePath = game.exePath || '';
  if (!fs.existsSync(exePath)) {
    return { ok: false, error: 'Executable not found: ' + exePath };
  }

  const ext = path.extname(exePath).toLowerCase();
  game.playCount = (game.playCount || 0) + 1;
  game.lastPlayed = new Date().toISOString();

  if (process.platform === 'win32' && ext === '.exe') {
    let child;
    try {
      let cwd = game.workingDir && game.workingDir.trim() ? game.workingDir : path.dirname(exePath);
      if (!fs.existsSync(cwd)) cwd = path.dirname(exePath);
      child = spawn(exePath, parseArgs(game.args || ''), { cwd, windowsHide: true });
    } catch (err) {
      return { ok: false, error: err.message };
    }

    running.set(id, { child, startedAt: Date.now() });

    child.on('error', (err) => {
      running.delete(id);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('launch-error', { name: game.name, error: err.message });
      }
      broadcast();
    });

    child.on('exit', () => {
      const entry = running.get(id);
      running.delete(id);
      if (entry) {
        game.totalSeconds = Math.max(
          0,
          Math.round((game.totalSeconds || 0) + (Date.now() - entry.startedAt) / 1000)
        );
      }
      saveStore();
      broadcast();
    });

    saveStore();
    broadcast();
    return { ok: true };
  }

  // Non-.exe file (or non-Windows): let the OS open it, no playtime tracking.
  shell.openPath(exePath);
  saveStore();
  broadcast();
  return { ok: true, tracked: false };
}

// ---------------------------------------------------------------------------
// IPC handlers (the UI talks to us only through these)
// ---------------------------------------------------------------------------

ipcMain.handle('get-games', () => publicGames());

ipcMain.handle('save-game', (_event, data) => {
  const name = String((data && data.name) || '').trim();
  const exePath = String((data && data.exePath) || '').trim();
  if (!name || !exePath) {
    return { ok: false, error: 'Name and executable path are required.' };
  }

  let warning = '';
  if (!fs.existsSync(exePath)) {
    warning = 'This path does not exist on this machine (saved anyway).';
  }

  const fields = {
    name,
    exePath,
    args: String((data && data.args) || '').trim(),
    workingDir: String((data && data.workingDir) || '').trim(),
    cover: String((data && data.cover) || '').trim(),
    category: String((data && data.category) || '').trim(),
    description: String((data && data.description) || '').trim(),
    favorite: !!(data && data.favorite),
  };

  if (data && data.id) {
    const game = findGame(data.id);
    if (!game) return { ok: false, error: 'Game not found.' };
    const oldCover = game.cover || '';
    Object.assign(game, fields);
    // Best effort: remove the old copied cover if it was replaced/removed.
    if (oldCover && oldCover !== game.cover && oldCover.startsWith(coversDir())) {
      try { fs.unlinkSync(oldCover); } catch (err) { /* ignore */ }
    }
    saveStore();
    broadcast();
    return { ok: true, game: publicGame(game), warning };
  }

  const game = {
    id: crypto.randomUUID(),
    addedAt: new Date().toISOString(),
    playCount: 0,
    totalSeconds: 0,
    lastPlayed: null,
    ...fields,
  };
  store.games.push(game);
  saveStore();
  broadcast();
  return { ok: true, game: publicGame(game), warning };
});

ipcMain.handle('delete-game', (_event, id) => {
  const idx = store.games.findIndex((g) => g.id === id);
  if (idx === -1) return { ok: false, error: 'Game not found.' };
  const [removed] = store.games.splice(idx, 1);
  if (removed.cover && removed.cover.startsWith(coversDir())) {
    try { fs.unlinkSync(removed.cover); } catch (err) { /* ignore */ }
  }
  saveStore();
  broadcast();
  return { ok: true };
});

ipcMain.handle('launch-game', (_event, id) => launchGameById(id));

ipcMain.handle('get-running', () => [...running.keys()]);

ipcMain.handle('pick-exe', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select the game executable',
    properties: ['openFile'],
    filters: [
      { name: 'Game executable', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
});

ipcMain.handle('pick-cover', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select a cover image',
    properties: ['openFile'],
    filters: [
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] },
    ],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const src = res.filePaths[0];
  const ext = path.extname(src).toLowerCase() || '.png';
  try {
    fs.mkdirSync(coversDir(), { recursive: true });
    // Copy into our own folder so the cover survives even if the source is moved.
    const dest = path.join(coversDir(), crypto.randomUUID() + ext);
    fs.copyFileSync(src, dest);
    return { path: dest, url: fileUrlFor(dest) };
  } catch (err) {
    throw new Error('Could not copy cover image: ' + err.message);
  }
});

ipcMain.handle('scan-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select a folder to scan for games',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const dir = res.filePaths[0];
  return { dir, exes: walkDirForExe(dir) };
});

ipcMain.handle('batch-add', (_event, paths) => {
  if (!Array.isArray(paths)) return { ok: false, error: 'Invalid input.' };
  let added = 0;
  for (const p of paths) {
    if (typeof p !== 'string' || !p.trim()) continue;
    const exePath = p.trim();
    const base = path.basename(exePath).replace(/\.[^.]+$/, '') || 'Game';
    store.games.push({
      id: crypto.randomUUID(),
      name: uniqueName(base),
      exePath,
      args: '',
      workingDir: '',
      cover: '',
      category: '',
      description: '',
      favorite: false,
      playCount: 0,
      totalSeconds: 0,
      lastPlayed: null,
      addedAt: new Date().toISOString(),
    });
    added++;
  }
  saveStore();
  broadcast();
  return { ok: true, added };
});

ipcMain.handle('show-in-explorer', (_event, id) => {
  const game = findGame(id);
  if (!game) return { ok: false };
  shell.showItemInFolder(game.exePath);
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Window lifecycle
// ---------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0a0a12',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Someone tried to open a second hub window - focus the existing one.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    loadStore();
    fs.mkdirSync(coversDir(), { recursive: true });
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
