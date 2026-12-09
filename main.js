'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const {
  parseArgs,
  walkDirForExe,
  stripQuotes,
  buildPowerShellLaunchCommand,
  buildShortcutInfoCommand,
  resolveFolderTarget,
  findElectronProjectRoot,
  readPackageJson,
  isLaunchableProject,
} = require('./lib/utils');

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

/** Ask PowerShell what a .lnk shortcut points to. Resolves {target,args,dir} or null. */
function resolveShortcut(lnkPath) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', buildShortcutInfoCommand(lnkPath)],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        if (err) return resolve(null);
        try {
          const info = JSON.parse(String(stdout || '').trim());
          resolve({
            target: stripQuotes(String(info.target || '')),
            args: String(info.args || ''),
            dir: stripQuotes(String(info.dir || '')),
          });
        } catch (err2) {
          resolve(null);
        }
      }
    );
  });
}

/** Spawn-failure text with the most likely fix appended. */
function friendlyLaunchError(err) {
  const msg = (err && err.message) ? err.message : String(err || 'unknown error');
  if (/EACCES|EPERM|740|requires elevation/i.test(msg)) {
    return msg + ' - the game may need admin rights. Right-click the card and use "Run as administrator".';
  }
  if (/ENOENT/i.test(msg)) {
    return msg + ' - check the .exe path in Edit (file moved or deleted?).';
  }
  return msg;
}

/** Wire up playtime tracking + error reporting for a spawned child process.
 *  failHint replaces the generic "game died" hint when the launch recipe
 *  knows exactly what usually goes wrong (npm projects, Electron projects). */
function trackChild(id, game, child, failHint) {
  running.set(id, { child, startedAt: Date.now() });

  child.on('error', (err) => {
    running.delete(id);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('launch-error', { name: game.name, error: friendlyLaunchError(err) });
    }
    broadcast();
  });

  child.on('exit', (code) => {
    const entry = running.get(id);
    running.delete(id);
    if (entry) {
      const playedSeconds = Math.max(0, Math.round((Date.now() - entry.startedAt) / 1000));
      game.totalSeconds = Math.max(0, Math.round((game.totalSeconds || 0) + playedSeconds));
      // Died almost immediately with an error code: the game almost certainly
      // did not really start (missing files, needs admin, blocked by antivirus...).
      if (code != null && code !== 0 && playedSeconds < 10 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('launch-error', {
          name: game.name,
          error: failHint
            ? game.name + ' closed at once (code ' + code + '). ' + failHint
            : 'exited immediately (code ' + code +
               '). It may need admin rights (try "Run as administrator"), missing runtime files, or was blocked by antivirus.',
        });
      }
    }
    saveStore();
    broadcast();
  });
}

/** Shared tail for every launch recipe: spawn, track, persist, notify the UI. */
function spawnTracked(id, game, command, args, cwd, opts = {}) {
  let child;
  try {
    // stdio:'ignore' avoids the stdout pipe buffer that can freeze some games;
    // detached:true lets the game survive if the hub closes.
    child = spawn(command, args, { cwd: cwd || undefined, detached: true, stdio: 'ignore', windowsHide: true });
  } catch (err) {
    return { ok: false, error: friendlyLaunchError(err) };
  }
  child.unref();
  trackChild(id, game, child, opts.failHint);
  saveStore();
  broadcast();
  return { ok: true, admin: !!opts.admin, via: opts.via || '' };
}

async function launchGameById(id, opts = {}) {
  const asAdmin = !!(opts && opts.asAdmin);
  const game = findGame(id);
  if (!game) return { ok: false, error: 'Game not found.' };
  if (running.has(id)) return { ok: true, alreadyRunning: true };

  // Users often paste paths with quotes around them - clean up before checking.
  const exePath = stripQuotes(game.exePath || '');
  if (!exePath) return { ok: false, error: 'No executable path saved for this game.' };
  if (exePath !== game.exePath) game.exePath = exePath; // self-heal the stored value
  const workingDir = stripQuotes(game.workingDir || '');

  if (!fs.existsSync(exePath)) {
    return { ok: false, error: 'Executable not found: ' + exePath };
  }

  let exe = exePath;
  let ext = path.extname(exe).toLowerCase();
  let cwd = workingDir && fs.existsSync(workingDir) ? workingDir : path.dirname(exe);
  const args = parseArgs(game.args || '');

  const ELECTRON_FAIL_HINT =
    'its Electron runtime could not start - run "npm install" inside the project folder and try again.';

  // --- Folder entries: the game points at a directory. This is how people add
  // npm/Electron projects (e.g. a cloned void-launcher) or game folders where
  // they did not want to hunt for the exact .exe. Resolve it to a real target.
  let isDir = false;
  try {
    isDir = fs.statSync(exe).isDirectory();
  } catch (err) {
    isDir = false;
  }
  if (isDir) {
    const resolved = resolveFolderTarget(exe);
    if (!resolved) {
      return {
        ok: false,
        error:
          'That folder has no .exe file and no npm/Electron project inside. ' +
          'Use Edit and point at the program you want to start.',
      };
    }
    if (resolved.kind === 'electron-project') {
      // Launch the project with its own bundled Electron: tracked playtime.
      game.workingDir = resolved.projectRoot;
      game.playCount = (game.playCount || 0) + 1;
      game.lastPlayed = new Date().toISOString();
      return spawnTracked(id, game, resolved.electronExe, [resolved.projectRoot].concat(args), resolved.projectRoot, {
        via: 'electron-project',
        failHint: ELECTRON_FAIL_HINT,
      });
    }
    if (resolved.kind === 'npm-start') {
      // No local Electron runtime - let npm run the start script instead.
      game.workingDir = resolved.projectRoot;
      game.playCount = (game.playCount || 0) + 1;
      game.lastPlayed = new Date().toISOString();
      const win = process.platform === 'win32';
      return spawnTracked(
        id,
        game,
        win ? 'cmd.exe' : 'npm',
        win ? ['/d', '/s', '/c', 'npm', 'start'] : ['start'],
        resolved.projectRoot,
        {
          via: 'npm-start',
          failHint:
            'npm could not start it - is Node.js installed, and was "npm install" run in the project folder?',
        }
      );
    }
    // A folder with one obvious .exe: switch to that file and remember it.
    game.exePath = resolved.exePath;
    exe = resolved.exePath;
    ext = '.exe';
    cwd = workingDir && fs.existsSync(workingDir) ? workingDir : path.dirname(exe);
  }

  game.playCount = (game.playCount || 0) + 1;
  game.lastPlayed = new Date().toISOString();

  // --- Windows shortcut: follow the .lnk to the real exe so we can track it ---
  if (process.platform === 'win32' && ext === '.lnk' && !asAdmin) {
    const info = await resolveShortcut(exe);
    if (info && info.target && fs.existsSync(info.target) &&
        path.extname(info.target).toLowerCase() === '.exe') {
      const dir = info.dir && fs.existsSync(info.dir) ? info.dir : path.dirname(info.target);
      return spawnTracked(id, game, info.target, parseArgs(info.args || '').concat(args), dir, { via: 'shortcut' });
    }
    // Could not resolve the shortcut - let Windows open it as-is.
    shell.openPath(exe);
    saveStore();
    broadcast();
    return { ok: true, tracked: false };
  }

  // --- A bare electron.exe (usually picked from a project's node_modules) is
  // meaningless on its own - it would just open Electron's demo app. Attach
  // the npm project folder it belongs to (e.g. void-launcher).
  if (process.platform === 'win32' && ext === '.exe' && !asAdmin && !args.length &&
      path.basename(exe).toLowerCase() === 'electron.exe') {
    let projectRoot = null;
    if (fs.existsSync(cwd) && fs.statSync(cwd).isDirectory() && isLaunchableProject(readPackageJson(cwd))) {
      projectRoot = cwd;
    } else {
      projectRoot = findElectronProjectRoot(exe);
    }
    if (projectRoot) {
      game.workingDir = projectRoot;
      return spawnTracked(id, game, exe, [projectRoot].concat(args), projectRoot, {
        via: 'electron-project',
        failHint: ELECTRON_FAIL_HINT,
      });
    }
    // No project found around it: fall through and spawn it as-is.
  }

  if (process.platform === 'win32' && (ext === '.exe' || ext === '.bat' || ext === '.cmd' || asAdmin)) {
    if (asAdmin) {
      // Elevated start (UAC prompt). The hidden powershell wrapper waits for
      // the game to exit, so playtime tracking still works.
      return spawnTracked(
        id,
        game,
        'powershell.exe',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', buildPowerShellLaunchCommand(exe, args, cwd, { elevated: true })],
        cwd,
        { admin: true }
      );
    }
    if (ext === '.bat' || ext === '.cmd') {
      // Batch launchers: run through PowerShell so quoting of spaces works.
      return spawnTracked(
        id,
        game,
        'powershell.exe',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', buildPowerShellLaunchCommand(exe, args, cwd, { hidden: true })],
        cwd,
        {}
      );
    }
    // Direct .exe launch.
    return spawnTracked(id, game, exe, args, cwd, {});
  }

  // Anything else (or non-Windows): let the OS open it, no playtime tracking.
  shell.openPath(exe);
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
  const rawPath = stripQuotes(String((data && data.exePath) || ''));
  if (!name || !rawPath) {
    return { ok: false, error: 'Name and executable path are required.' };
  }

  let exePath = rawPath;
  let workingDir = stripQuotes(String((data && data.workingDir) || ''));
  let warning = '';
  let note = '';

  // The path may be a FOLDER (a game folder or an npm/Electron project such
  // as void-launcher). Resolve it to something launchable right away.
  let stat = null;
  try {
    stat = fs.statSync(exePath);
  } catch (err) {
    stat = null;
  }
  if (stat && stat.isDirectory()) {
    const resolved = resolveFolderTarget(exePath);
    if (!resolved) {
      return {
        ok: false,
        error: 'That folder has no .exe file and no npm/Electron project inside it.',
      };
    }
    if (resolved.kind === 'exe') {
      exePath = resolved.exePath; // remember the real .exe inside the folder
      note = 'Saved as ' + path.basename(resolved.exePath) + ' (found inside the folder).';
    } else {
      // Keep the folder; launch runs the project recipe each time.
      if (!workingDir) workingDir = resolved.projectRoot;
      note =
        resolved.kind === 'electron-project'
          ? 'Added as an Electron project - it will be started with its bundled Electron.'
          : 'Added as an npm project - it will be started with "npm start".';
    }
  } else if (!stat) {
    warning = 'This path does not exist on this machine (saved anyway).';
  }

  const fields = {
    name,
    exePath,
    args: String((data && data.args) || '').trim(),
    workingDir,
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
    return { ok: true, game: publicGame(game), warning, note };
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
  return { ok: true, game: publicGame(game), warning, note };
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

ipcMain.handle('launch-game-admin', (_event, id) => launchGameById(id, { asAdmin: true }));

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

ipcMain.handle('pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select a game folder or npm/Electron project',
    properties: ['openDirectory'],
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
  let skipped = 0;
  for (const p of paths) {
    if (typeof p !== 'string' || !p.trim()) continue;
    const exePath = stripQuotes(p);

    // A directory from the scan (npm/Electron project or plain game folder):
    // work out what to store so Play works on the first click.
    let dir = null;
    try {
      if (fs.statSync(exePath).isDirectory()) dir = exePath;
    } catch (err) {
      dir = null;
    }
    if (dir) {
      const resolved = resolveFolderTarget(dir);
      if (!resolved) {
        skipped++;
        continue;
      }
      if (resolved.kind === 'exe') {
        store.games.push({
          id: crypto.randomUUID(),
          name: uniqueName(path.basename(resolved.exePath).replace(/\.[^.]+$/, '') || 'Game'),
          exePath: resolved.exePath,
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
      } else {
        // Keep the project folder itself as the entry.
        const pkg = readPackageJson(resolved.projectRoot) || {};
        const nm = String(pkg.productName || pkg.name || '').trim() || path.basename(resolved.projectRoot) || 'Project';
        store.games.push({
          id: crypto.randomUUID(),
          name: uniqueName(nm),
          exePath: resolved.projectRoot,
          args: '',
          workingDir: resolved.projectRoot,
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
      continue;
    }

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
  return { ok: true, added, skipped };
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
