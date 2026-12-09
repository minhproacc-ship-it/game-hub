'use strict';

/* ============================================================
 * GAME HUB - renderer (UI logic)
 * In Electron, window.hub is exposed by preload.js.
 * In a normal browser (demo mode) the mock below kicks in so the
 * UI can be previewed with sample data.
 *
 * IMPORTANT: everything below lives inside an IIFE on purpose.
 * preload.js exposes `window.hub` via contextBridge, which creates
 * a non-configurable global property. A top-level `const hub = ...`
 * in this file would collide with it and throw
 * "Identifier 'hub' has already been declared", which would kill the
 * whole script and leave every button dead. Function scope is safe.
 * ============================================================ */

(function () {

// Never fail silently: surface unexpected errors as a toast so
// problems are visible instead of "buttons do nothing".
window.addEventListener('error', (ev) => {
  try { toast('UI error: ' + (ev.message || 'unknown'), 'error'); } catch (err) { /* ignore */ }
});
window.addEventListener('unhandledrejection', (ev) => {
  const reason = ev && ev.reason;
  const msg = reason && reason.message ? reason.message : String(reason || 'unknown');
  try { toast('Unexpected error: ' + msg, 'error'); } catch (err) { /* ignore */ }
});

function createMockHub() {
  const now = Date.now();
  const day = 86400000;

  const svgCover = (hue, label) => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="hsl(' + hue + ',60%,32%)"/>' +
      '<stop offset="1" stop-color="hsl(' + hue + ',70%,10%)"/></linearGradient></defs>' +
      '<rect width="300" height="400" fill="url(#g)"/>' +
      '<circle cx="150" cy="182" r="72" fill="none" stroke="hsla(' + hue + ',85%,72%,0.45)" stroke-width="2"/>' +
      '<text x="150" y="200" font-family="Segoe UI, sans-serif" font-size="52" font-weight="bold" ' +
      'fill="hsla(' + hue + ',85%,82%,0.9)" text-anchor="middle">' + label + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };

  const base = {
    args: '',
    workingDir: '',
    description: '',
    favorite: false,
    playCount: 0,
    totalSeconds: 0,
    lastPlayed: null,
    cover: '',
  };

  const games = [
    { ...base, id: 'g1', name: 'Neon Drift', exePath: 'C:\\Games\\neon-drift\\ND.exe', category: 'Racing', favorite: true, playCount: 42, totalSeconds: 223200, lastPlayed: new Date(now - 2 * 3600000).toISOString(), cover: svgCover(288, 'ND'), addedAt: new Date(now - 90 * day).toISOString() },
    { ...base, id: 'g2', name: 'Starfall RPG', exePath: 'D:\\Games\\starfall\\Starfall.exe', category: 'RPG', favorite: true, playCount: 18, totalSeconds: 515400, lastPlayed: new Date(now - 26 * 3600000).toISOString(), cover: svgCover(210, 'SF'), addedAt: new Date(now - 200 * day).toISOString() },
    { ...base, id: 'g3', name: 'Cyber Strike', exePath: 'D:\\Games\\cyber-strike\\CS.exe', category: 'FPS', playCount: 31, totalSeconds: 310200, lastPlayed: new Date(now - 3 * day).toISOString(), addedAt: new Date(now - 150 * day).toISOString() },
    { ...base, id: 'g4', name: 'Pixel Dungeon', exePath: 'C:\\Games\\pixel-dungeon\\PD.exe', category: 'Indie', playCount: 7, totalSeconds: 41400, lastPlayed: new Date(now - 9 * day).toISOString(), cover: svgCover(322, 'PD'), addedAt: new Date(now - 60 * day).toISOString() },
    { ...base, id: 'g5', name: 'Turbo Rally', exePath: 'D:\\Games\\turbo-rally\\TR.exe', category: 'Racing', playCount: 12, totalSeconds: 76800, lastPlayed: new Date(now - 12 * day).toISOString(), addedAt: new Date(now - 120 * day).toISOString() },
    { ...base, id: 'g6', name: 'Silent Depths', exePath: 'D:\\Games\\silent-depths\\SD.exe', category: 'Horror', playCount: 3, totalSeconds: 21600, lastPlayed: new Date(now - 20 * day).toISOString(), addedAt: new Date(now - 45 * day).toISOString() },
    { ...base, id: 'g7', name: 'Mecha Arena', exePath: 'C:\\Games\\mecha-arena\\MA.exe', category: 'Action', playCount: 26, totalSeconds: 154800, lastPlayed: new Date(now - 5 * day).toISOString(), addedAt: new Date(now - 300 * day).toISOString() },
    { ...base, id: 'g8', name: 'Farm Valley', exePath: 'D:\\Games\\farm-valley\\FV.exe', category: 'Simulation', playCount: 9, totalSeconds: 330000, lastPlayed: new Date(now - 30 * day).toISOString(), addedAt: new Date(now - 400 * day).toISOString() },
    { ...base, id: 'g9', name: 'Space Runner', exePath: 'C:\\Games\\space-runner\\SR.exe', category: 'Arcade', playCount: 15, totalSeconds: 29400, lastPlayed: new Date(now - 55 * day).toISOString(), addedAt: new Date(now - 500 * day).toISOString() },
  ];

  const running = new Set(['g2']);
  const updatedCbs = [];
  const pub = (g) => ({ ...g, coverUrl: g.cover || '' });
  const emit = () => {
    const payload = games.map(pub);
    updatedCbs.forEach((cb) => cb(payload));
  };

  return {
    getGames: async () => games.map(pub),
    saveGame: async (data) => {
      let g = data && data.id ? games.find((x) => x.id === data.id) : null;
      if (g) {
        Object.assign(g, { ...data, id: g.id });
      } else {
        g = { ...base, id: 'mock-' + Math.random().toString(36).slice(2, 8), addedAt: new Date().toISOString(), ...data };
        games.push(g);
      }
      emit();
      return { ok: true, game: pub(g), warning: '' };
    },
    deleteGame: async (id) => {
      const i = games.findIndex((x) => x.id === id);
      if (i > -1) games.splice(i, 1);
      running.delete(id);
      emit();
      return { ok: true };
    },
    launchGame: async (id) => {
      const g = games.find((x) => x.id === id);
      if (!g) return { ok: false, error: 'Game not found.' };
      if (running.has(id)) return { ok: true, alreadyRunning: true };
      running.add(id);
      g.playCount = (g.playCount || 0) + 1;
      g.lastPlayed = new Date().toISOString();
      emit();
      return { ok: true };
    },
    launchGameAdmin: async (id) => {
      const g = games.find((x) => x.id === id);
      if (!g) return { ok: false, error: 'Game not found.' };
      if (running.has(id)) return { ok: true, alreadyRunning: true };
      running.add(id);
      g.playCount = (g.playCount || 0) + 1;
      g.lastPlayed = new Date().toISOString();
      emit();
      return { ok: true, admin: true };
    },
    getRunningIds: async () => [...running],
    pickExe: async () => prompt('Path to the game executable (demo mode)') || null,
    pickFolder: async () => prompt('Game folder or npm/Electron project folder (demo mode)') || null,
    pickCover: async () => {
      const v = prompt('Cover image path or URL (demo mode)') || '';
      return v ? { path: v, url: v } : null;
    },
    scanFolder: async () => ({
      dir: 'D:\\Games (demo)',
      exes: [
        { path: 'D:\\Games\\Blaze Kart\\BlazeKart.exe', name: 'BlazeKart.exe', size: 42387843, recommended: true },
        { path: 'D:\\Games\\Ironfall\\Ironfall.exe', name: 'Ironfall.exe', size: 154204928, recommended: true },
        { path: 'D:\\Games\\Ironfall\\Redist\\DXSETUP.exe', name: 'DXSETUP.exe', size: 1047552, recommended: false },
        { path: 'D:\\Games\\Lumen\\Lumen.exe', name: 'Lumen.exe', size: 89129984, recommended: true },
        { path: 'D:\\Games\\void-launcher', name: 'void-launcher', size: 0, recommended: true, isProject: true },
      ],
    }),
    batchAdd: async (paths) => {
      paths.forEach((p) => {
        const name = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
        games.push({ ...base, id: 'mock-' + Math.random().toString(36).slice(2, 8), name, exePath: p, workingDir: name.indexOf('.') === -1 ? p : '', addedAt: new Date().toISOString() });
      });
      emit();
      return { ok: true, added: paths.length, skipped: 0 };
    },
    showInExplorer: async () => {},
    onGamesUpdated: (cb) => updatedCbs.push(cb),
    onLaunchError: () => {},
  };
}

const hub = window.hub || createMockHub();

/* ---------------- state ---------------- */

const state = {
  games: [],
  filter: 'all', // 'all' | 'favorites' | 'cat:<name>'
  search: '',
  runningIds: new Set(),
  editingId: null,
};

const formState = { cover: '' };
let pendingRemoveId = null;

/* ---------------- helpers ---------------- */

const $ = (sel) => document.querySelector(sel);

const ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 6h-8l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2z"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>',
};

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hueFromString(s) {
  let h = 0;
  const str = String(s || 'x');
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 360;
}

function playtimeLabel(sec) {
  sec = sec || 0;
  if (sec < 3600) return Math.round(sec / 60) + ' min';
  return (sec / 3600).toFixed(1) + ' h';
}

function lastPlayedLabel(iso) {
  if (!iso) return 'never';
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return days + ' days ago';
  return d.toLocaleDateString();
}

function findGame(id) {
  return state.games.find((g) => g.id === id) || null;
}

function visibleGames() {
  const q = state.search.trim().toLowerCase();
  const list = state.games.filter((g) => {
    if (state.filter === 'favorites' && !g.favorite) return false;
    if (state.filter.startsWith('cat:') && g.category !== state.filter.slice(4)) return false;
    if (q) {
      const hay = (g.name + ' ' + (g.category || '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return list.sort((a, b) => {
    if (!!b.favorite !== !!a.favorite) return b.favorite ? 1 : -1;
    const al = a.lastPlayed ? Date.parse(a.lastPlayed) : 0;
    const bl = b.lastPlayed ? Date.parse(b.lastPlayed) : 0;
    if (al !== bl) return bl - al;
    return String(a.name).localeCompare(String(b.name));
  });
}

function fileUrlForPreview(c) {
  if (/^(https?:|data:)/i.test(c)) return c;
  let n = String(c).replace(/\\/g, '/');
  if (!n.startsWith('/')) n = '/' + n;
  return 'file://' + encodeURI(n);
}

/* ---------------- rendering ---------------- */

function coverHtml(g) {
  if (g.coverUrl) {
    return '<img src="' + escapeHtml(g.coverUrl) + '" alt="" loading="lazy" />';
  }
  const hue = hueFromString(g.id || g.name);
  const letter = escapeHtml((String(g.name || '?').trim().charAt(0) || '?').toUpperCase());
  return (
    '<div class="ph" style="--ph-a: hsl(' + hue + ', 60%, 26%); --ph-b: hsl(' + hue + ', 65%, 10%)">' +
    letter + '</div>'
  );
}

function cardHtml(g) {
  const isRunning = state.runningIds.has(g.id);
  const plays = g.playCount || 0;
  return (
    '<article class="card" data-id="' + escapeHtml(g.id) + '">' +
      '<div class="cover' + (isRunning ? ' running' : '') + '">' +
        coverHtml(g) +
        (isRunning ? '<div class="running-badge">Running</div>' : '') +
        '<button class="fav-btn' + (g.favorite ? ' on' : '') + '" data-act="fav" title="Favorite">' + ICONS.star + '</button>' +
        '<button class="play-btn" data-act="play" title="Play ' + escapeHtml(g.name) + '">' + ICONS.play + '</button>' +
        '<button class="more-btn" data-act="more" title="More options">' + ICONS.dots + '</button>' +
      '</div>' +
      '<div class="info">' +
        '<div class="name" title="' + escapeHtml(g.name) + '">' + escapeHtml(g.name) + '</div>' +
        '<div class="meta">' +
          '<span class="cat">' + escapeHtml(g.category || 'Uncategorized') + '</span>' +
          '<span class="dot">-</span><span>' + playtimeLabel(g.totalSeconds) + '</span>' +
          '<span class="dot">-</span><span>' + plays + (plays === 1 ? ' play' : ' plays') + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="menu hidden">' +
        '<button data-menu="play">' + ICONS.play + 'Play</button>' +
        '<button data-menu="admin">' + ICONS.shield + 'Run as administrator</button>' +
        '<button data-menu="edit">' + ICONS.pencil + 'Edit</button>' +
        '<button data-menu="explorer">' + ICONS.folder + 'Show in Explorer</button>' +
        '<button data-menu="remove" class="danger">' + ICONS.trash + 'Remove</button>' +
      '</div>' +
    '</article>'
  );
}

function render() {
  const games = state.games;

  $('#countAll').textContent = games.length;
  $('#countFav').textContent = games.filter((g) => g.favorite).length;

  const cats = [...new Set(games.map((g) => (g.category || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  $('#categories').innerHTML = cats.length
    ? cats
        .map((c) => {
          const n = games.filter((g) => g.category === c).length;
          return (
            '<button class="nav-item' + (state.filter === 'cat:' + c ? ' active' : '') +
            '" data-filter="cat:' + escapeHtml(c) + '">' + escapeHtml(c) +
            '<span class="count">' + n + '</span></button>'
          );
        })
        .join('')
    : '<div class="nav-empty">No categories yet</div>';

  document.querySelectorAll('#nav .nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.filter === state.filter);
  });

  const totalSec = games.reduce((s, g) => s + (g.totalSeconds || 0), 0);
  $('#sidebarStats').innerHTML =
    '<b>' + games.length + '</b> games in hub<br><b>' + playtimeLabel(totalSec) + '</b> total playtime';

  const grid = $('#grid');
  const visible = visibleGames();
  grid.innerHTML = visible.map(cardHtml).join('');

  const empty = visible.length === 0;
  $('#emptyState').classList.toggle('hidden', !empty);
  if (empty) {
    const noGamesAtAll = games.length === 0;
    $('#emptyHint').textContent = noGamesAtAll
      ? 'Add the games you love and launch them from one place.'
      : 'Nothing matches your search or filter.';
    $('#emptyActions').classList.toggle('hidden', !noGamesAtAll);
  }
}

/* ---------------- toasts ---------------- */

function toast(msg, type) {
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.classList.add('hide');
    setTimeout(() => el.remove(), 380);
  }, 2600);
}

/* ---------------- launching / favorites ---------------- */

async function launchGame(id, opts) {
  const admin = !!(opts && opts.admin);
  const g = findGame(id);
  if (!g) return;
  try {
    const res = admin ? await hub.launchGameAdmin(id) : await hub.launchGame(id);
    if (!res || !res.ok) {
      toast((res && res.error) || 'Could not launch game.', 'error');
      return;
    }
    if (res.alreadyRunning) {
      toast(g.name + ' is already running.', 'info');
      return;
    }
    if (res.tracked === false) {
      toast('Launched ' + g.name + ' (no playtime tracking for this file type).', 'info');
    } else if (res.via === 'electron-project') {
      toast('Launching ' + g.name + ' with its bundled Electron...', 'success');
    } else if (res.via === 'npm-start') {
      toast('Launching ' + g.name + ' via "npm start"...', 'success');
    } else if (admin || res.admin) {
      toast('Launching ' + g.name + ' as administrator... (confirm the Windows prompt)', 'success');
    } else {
      toast('Launching ' + g.name + '...', 'success');
    }
    refreshRunning();
  } catch (err) {
    toast('Could not launch game: ' + err.message, 'error');
  }
}

async function toggleFavorite(id) {
  const g = findGame(id);
  if (!g) return;
  try {
    const res = await hub.saveGame({ ...g, favorite: !g.favorite });
    if (!res || !res.ok) {
      toast((res && res.error) || 'Could not update.', 'error');
      return;
    }
    toast(res.game.favorite ? res.game.name + ' pinned to top.' : 'Removed from favorites.', 'info');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- menus ---------------- */

function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => m.classList.add('hidden'));
}

/* ---------------- game form ---------------- */

function updateCoverPreview() {
  const c = formState.cover;
  const el = $('#coverPreview');
  if (c) {
    el.innerHTML = '<img src="' + escapeHtml(fileUrlForPreview(c)) + '" alt="">';
  } else {
    el.innerHTML = '<span>No cover</span>';
  }
}

function openGameForm(g) {
  state.editingId = g ? g.id : null;
  $('#gameModalTitle').textContent = g ? 'Edit Game' : 'Add Game';
  $('#fName').value = g ? g.name : '';
  $('#fExe').value = g ? g.exePath : '';
  $('#fArgs').value = g ? g.args || '' : '';
  $('#fWorkdir').value = g ? g.workingDir || '' : '';
  $('#fCat').value = g ? g.category || '' : '';
  $('#fDesc').value = g ? g.description || '' : '';
  $('#fFav').checked = !!g && !!g.favorite;
  formState.cover = g ? g.cover || '' : '';
  $('#coverUrl').value = g && /^https?:/i.test(g.cover || '') ? g.cover : '';
  updateCoverPreview();

  const stats = $('#editStats');
  if (g) {
    stats.classList.remove('hidden');
    stats.textContent =
      'Plays: ' + (g.playCount || 0) +
      ' / Total: ' + playtimeLabel(g.totalSeconds) +
      ' / Last played: ' + lastPlayedLabel(g.lastPlayed);
  } else {
    stats.classList.add('hidden');
  }

  hideError();
  $('#gameModal').classList.remove('hidden');
  setTimeout(() => $('#fName').focus(), 60);
}

function closeGameForm() {
  $('#gameModal').classList.add('hidden');
  state.editingId = null;
}

function showError(msg) {
  const el = $('#formError');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function hideError() {
  $('#formError').classList.add('hidden');
}

/* ---------------- scan ---------------- */

async function startScan() {
  try {
    const res = await hub.scanFolder();
    if (!res) return; // user canceled the folder dialog
    if (!res.exes.length) {
      toast('No .exe files or npm projects found in that folder.', 'error');
      return;
    }
    const maxShow = 400;
    const list = res.exes.slice(0, maxShow);
    $('#scanDir').textContent = res.dir;
    $('#scanList').innerHTML =
      list
        .map((x) => {
          const isProject = !!x.isProject;
          const mb = !isProject && x.size ? (x.size / 1048576).toFixed(0) + ' MB' : '';
          return (
            '<label class="scan-item">' +
              '<input type="checkbox" data-path="' + escapeHtml(x.path) + '"' + (x.recommended ? ' checked' : '') + '>' +
              '<span class="exe-ico' + (isProject ? ' npm' : '') + '">' + (isProject ? 'NPM' : 'EXE') + '</span>' +
              '<span class="scan-text">' +
                '<span class="fname">' + escapeHtml(x.name) + '</span>' +
                '<span class="fpath">' + escapeHtml(x.path) + '</span>' +
              '</span>' +
              '<span class="size">' + (isProject ? 'project' : mb) + '</span>' +
            '</label>'
          );
        })
        .join('') +
      (res.exes.length > maxShow
        ? '<p class="dim small">...and ' + (res.exes.length - maxShow) + ' more (showing the first ' + maxShow + ')</p>'
        : '');
    updateScanCount();
    $('#scanModal').classList.remove('hidden');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function updateScanCount() {
  const all = document.querySelectorAll('#scanList input');
  const checked = document.querySelectorAll('#scanList input:checked');
  $('#scanCount').textContent = checked.length + ' of ' + all.length + ' selected';
}

function closeScan() {
  $('#scanModal').classList.add('hidden');
}

/* ---------------- confirm remove ---------------- */

function openConfirmRemove(id) {
  const g = findGame(id);
  if (!g) return;
  pendingRemoveId = id;
  $('#confirmText').innerHTML = 'Remove <b>' + escapeHtml(g.name) + '</b> from your hub?';
  $('#confirmModal').classList.remove('hidden');
}

function closeConfirm() {
  $('#confirmModal').classList.add('hidden');
  pendingRemoveId = null;
}

function closeAllModals() {
  closeGameForm();
  closeScan();
  closeConfirm();
}

/* ---------------- running badge polling ---------------- */

async function refreshRunning() {
  try {
    const ids = await hub.getRunningIds();
    const next = new Set(Array.isArray(ids) ? ids : []);
    const before = [...state.runningIds].sort().join(',');
    const after = [...next].sort().join(',');
    state.runningIds = next;
    if (before !== after) render();
  } catch (err) {
    /* ignore */
  }
}

/* ---------------- events ---------------- */

const grid = $('#grid');

grid.addEventListener('click', (ev) => {
  const card = ev.target.closest('.card');
  if (!card) return;
  const id = card.dataset.id;

  const actBtn = ev.target.closest('[data-act]');
  if (actBtn) {
    const act = actBtn.dataset.act;
    if (act === 'play') {
      closeMenus();
      launchGame(id);
    } else if (act === 'fav') {
      toggleFavorite(id);
    } else if (act === 'more') {
      const menu = card.querySelector('.menu');
      const wasOpen = !menu.classList.contains('hidden');
      closeMenus();
      if (!wasOpen) menu.classList.remove('hidden');
    }
    return;
  }

  const menuBtn = ev.target.closest('[data-menu]');
  if (menuBtn) {
    switch (menuBtn.dataset.menu) {
      case 'play': launchGame(id); break;
      case 'admin': launchGame(id, { admin: true }); break;
      case 'edit': openGameForm(findGame(id)); break;
      case 'explorer': hub.showInExplorer(id); break;
      case 'remove': openConfirmRemove(id); break;
    }
    closeMenus();
    return;
  }

  closeMenus();
});

grid.addEventListener('dblclick', (ev) => {
  const card = ev.target.closest('.card');
  if (card) launchGame(card.dataset.id);
});

document.addEventListener('click', (ev) => {
  if (!ev.target.closest('.menu') && !ev.target.closest('[data-act="more"]')) closeMenus();
});

$('#nav').addEventListener('click', (ev) => {
  const btn = ev.target.closest('.nav-item');
  if (!btn) return;
  state.filter = btn.dataset.filter;
  render();
});

const searchInput = $('#search');
searchInput.addEventListener('input', () => {
  state.search = searchInput.value;
  render();
});

$('#addBtn').addEventListener('click', () => openGameForm(null));
$('#emptyAddBtn').addEventListener('click', () => openGameForm(null));
$('#scanBtn').addEventListener('click', startScan);
$('#emptyScanBtn').addEventListener('click', startScan);
$('#gameCancelBtn').addEventListener('click', closeGameForm);
$('#scanCancelBtn').addEventListener('click', closeScan);
$('#confirmCancelBtn').addEventListener('click', closeConfirm);

document.querySelectorAll('.overlay').forEach((ov) => {
  ov.addEventListener('click', (ev) => {
    if (ev.target === ov) closeAllModals();
  });
});

document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  const openOverlay = document.querySelector('.overlay:not(.hidden)');
  if (openOverlay) {
    closeAllModals();
    closeMenus();
  } else if (document.activeElement === searchInput) {
    state.search = '';
    searchInput.value = '';
    render();
  } else {
    closeMenus();
  }
});

$('#exeBrowseBtn').addEventListener('click', async () => {
  try {
    const p = await hub.pickExe();
    if (p) {
      $('#fExe').value = p;
      if (!$('#fName').value.trim()) {
        $('#fName').value = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
      }
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#exeFolderBtn').addEventListener('click', async () => {
  try {
    const p = await hub.pickFolder();
    if (p) {
      $('#fExe').value = p;
      if (!$('#fName').value.trim()) {
        $('#fName').value = p.split(/[\\/]/).filter(Boolean).pop() || 'Game';
      }
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#coverBrowseBtn').addEventListener('click', async () => {
  try {
    const res = await hub.pickCover();
    if (res) {
      formState.cover = res.path;
      $('#coverUrl').value = '';
      updateCoverPreview();
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#coverUrl').addEventListener('input', () => {
  formState.cover = $('#coverUrl').value.trim();
  updateCoverPreview();
});

$('#gameForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const name = $('#fName').value.trim();
  const exePath = $('#fExe').value.trim();
  if (!name || !exePath) {
    showError('Please fill in the game name and the executable path.');
    return;
  }
  const data = {
    id: state.editingId || undefined,
    name,
    exePath,
    args: $('#fArgs').value.trim(),
    workingDir: $('#fWorkdir').value.trim(),
    category: $('#fCat').value.trim(),
    description: $('#fDesc').value.trim(),
    favorite: $('#fFav').checked,
    cover: formState.cover,
  };
  try {
    const res = await hub.saveGame(data);
    if (!res || !res.ok) {
      showError((res && res.error) || 'Could not save.');
      return;
    }
    closeGameForm();
    toast('Saved "' + name + '".', 'success');
    if (res.warning) toast(res.warning, 'error');
    if (res.note) toast(res.note);
  } catch (err) {
    showError(err.message);
  }
});

$('#scanList').addEventListener('change', updateScanCount);

$('#scanAddBtn').addEventListener('click', async () => {
  const paths = [...document.querySelectorAll('#scanList input:checked')].map((i) => i.dataset.path);
  if (!paths.length) {
    toast('Nothing selected.', 'error');
    return;
  }
  try {
    const res = await hub.batchAdd(paths);
    closeScan();
    toast('Added ' + ((res && res.added) || paths.length) + ' games.', 'success');
    if (res && res.skipped > 0) {
      toast('Skipped ' + res.skipped + ' folder' + (res.skipped === 1 ? '' : 's') + ' with no .exe or npm project inside.', 'error');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#confirmOkBtn').addEventListener('click', async () => {
  if (!pendingRemoveId) return;
  const g = findGame(pendingRemoveId);
  try {
    await hub.deleteGame(pendingRemoveId);
    closeConfirm();
    toast('Removed ' + (g ? '"' + g.name + '"' : 'game') + ' from the hub.', 'info');
  } catch (err) {
    closeConfirm();
    toast(err.message, 'error');
  }
});

/* ---------------- live updates from the main process ---------------- */

hub.onGamesUpdated((games) => {
  state.games = Array.isArray(games) ? games : [];
  render();
});

hub.onLaunchError((info) => {
  toast(
    'Could not launch ' + (info && info.name ? info.name : 'game') + ': ' +
    (info && info.error ? info.error : 'unknown error'),
    'error'
  );
});

/* ---------------- init ---------------- */

(async function init() {
  try {
    state.games = (await hub.getGames()) || [];
  } catch (err) {
    state.games = [];
    toast('Could not load the game list: ' + err.message, 'error');
  }
  render();
  refreshRunning();
  setInterval(refreshRunning, 2500);
})();

})();
