'use strict';

/**
 * Shared helpers used by the Electron main process.
 * Pure Node.js only (no Electron imports) so they are easy to test.
 */

const fs = require('fs');
const path = require('path');

/**
 * Split an argument string into an array, respecting double quotes.
 * Examples:
 *   parseArgs('-fullscreen -res 1920 1080')  => ['-fullscreen', '-res', '1920', '1080']
 *   parseArgs('-path "C:\\My Games\\save"')   => ['-path', 'C:\\My Games\\save']
 */
function parseArgs(str) {
  const out = [];
  if (!str || !str.trim()) return out;
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (/\s/.test(ch) && !inQuotes) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** Directories that never contain the real game executable. */
const SKIP_DIRS = new Set([
  'directx',
  'dotnet',
  '__installer',
  'installer',
  'installers',
  'redist',
  'vcredist',
  'redistributables',
  'support',
  'eula',
  'docs',
  // Dev folders: hundreds of tool binaries, never the game itself.
  'node_modules',
  '.git',
  '.cache',
  'coverage',
  '__pycache__',
  'logs',
]);

/** File names that look like installers/uninstallers/tools rather than games. */
const JUNK_EXE_RE = /(unins\d*|uninstall|setup|install|update|crash|error|report|redist|vcredist|dotnet|eula)/i;

/** Runtime/framework binaries - never the program you actually want to run. */
const FRAMEWORK_EXE_RE = /^(electron|node|nodejs|npm|npx|nw|java|javaw|python|pythonw|dotnet|mono|cmd|powershell)\.exe$/i;

/** True when an .exe file name looks like an actual game (not an installer or runtime). */
function isLikelyGameExe(fileName) {
  if (FRAMEWORK_EXE_RE.test(String(fileName))) return false;
  return !JUNK_EXE_RE.test(fileName);
}

/** Read and parse the package.json of a folder, or null when there is none. */
function readPackageJson(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return pkg && typeof pkg === 'object' ? pkg : null;
  } catch (err) {
    return null;
  }
}

/** True when a package.json describes something we know how to start. */
function isLaunchableProject(pkg) {
  if (!pkg) return false;
  if (typeof pkg.main === 'string' && pkg.main.trim()) return true;
  return Boolean(pkg.scripts && typeof pkg.scripts.start === 'string' && pkg.scripts.start.trim());
}

/** Path to the Electron runtime bundled in a project's node_modules, if any. */
function findBundledElectron(dir) {
  const dist = path.join(dir, 'node_modules', 'electron', 'dist');
  for (const name of ['electron.exe', 'electron']) {
    const p = path.join(dist, name);
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch (err) {
      /* not there */
    }
  }
  return null;
}

/**
 * A game entry may point at a FOLDER - users paste the folder of an
 * npm/Electron project (e.g. a cloned launcher such as void-launcher).
 * Work out how to launch it:
 *   { kind: 'electron-project', electronExe, projectRoot }  - run with the project's own Electron
 *   { kind: 'npm-start', projectRoot }                      - run `npm start`
 *   { kind: 'exe', exePath }                                 - the one obvious .exe inside
 *   null when nothing launchable is found.
 */
function resolveFolderTarget(dir) {
  const d = String(dir || '');
  try {
    if (!fs.statSync(d).isDirectory()) return null;
  } catch (err) {
    return null;
  }

  const pkg = readPackageJson(d);
  if (isLaunchableProject(pkg)) {
    if (typeof pkg.main === 'string' && pkg.main.trim()) {
      const electronExe = findBundledElectron(d);
      if (electronExe) return { kind: 'electron-project', electronExe, projectRoot: d };
    }
    if (pkg.scripts && typeof pkg.scripts.start === 'string' && pkg.scripts.start.trim()) {
      return { kind: 'npm-start', projectRoot: d };
    }
    return null;
  }

  // Plain folder: look for the obvious .exe directly inside.
  let entries = [];
  try {
    entries = fs.readdirSync(d);
  } catch (err) {
    return null;
  }
  const exes = entries.filter((n) => n.toLowerCase().endsWith('.exe'));
  if (!exes.length) return null;

  const want = path.basename(d).toLowerCase().replace(/[^a-z0-9]/g, '');
  // 1) An exe named exactly like the folder ("GameFoo\\GameFoo.exe").
  const exact = exes.find((n) => n.toLowerCase().replace(/[^a-z0-9]/g, '') === want + 'exe');
  if (exact) return { kind: 'exe', exePath: path.join(d, exact) };
  // 2) Exactly one exe at the top level - a good guess.
  if (exes.length === 1) return { kind: 'exe', exePath: path.join(d, exes[0]) };
  return null;
}

/**
 * Given an electron.exe (usually picked out of a project's node_modules), find
 * the npm project it belongs to: the first folder above the node_modules
 * segment that holds a launchable package.json. Without the project folder as
 * an argument, electron.exe would only open its own demo app.
 */
function findElectronProjectRoot(startPath) {
  let dir = path.dirname(String(startPath || ''));
  for (let hops = 0; hops < 12 && dir; hops++) {
    const parts = dir.split(path.sep);
    const idx = parts.lastIndexOf('node_modules');
    if (idx > 0) {
      const root = parts.slice(0, idx).join(path.sep);
      return isLaunchableProject(readPackageJson(root)) ? root : null;
    }
    if (isLaunchableProject(readPackageJson(dir))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Users often paste paths WITH surrounding quotes ("C:\Games\My Game\a.exe").
 * Strip one layer of matching double/single quotes so existsSync/spawn work.
 */
function stripQuotes(p) {
  let s = String(p == null ? '' : p).trim();
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}

/** Escape a value for the inside of a PowerShell single-quoted string. */
function psQuote(s) {
  return String(s == null ? '' : s).replace(/'/g, "''");
}

/**
 * Build a PowerShell command that Start-Process'es a program, waits for it to
 * exit and forwards its exit code. Used for "Run as administrator" (UAC) and
 * for .bat/.cmd launchers. The powershell.exe wrapper becomes our tracked
 * child, so playtime still works.
 *
 * Start-Process does NOT re-quote ArgumentList elements that contain spaces,
 * so each element is wrapped in double quotes here.
 */
function buildPowerShellLaunchCommand(exePath, args, cwd, opts = {}) {
  const clean = (Array.isArray(args) ? args : [])
    .map((a) => String(a).replace(/"/g, ''))
    .filter((a) => a.length > 0)
    .map((a) => '"' + a + '"');
  const argList = clean.map((a) => "'" + psQuote(a) + "'").join(',');

  let cmd = "$ErrorActionPreference='Stop';try{$p=Start-Process -FilePath '" + psQuote(exePath) + "'";
  if (argList) cmd += " -ArgumentList " + argList;
  if (cwd) cmd += " -WorkingDirectory '" + psQuote(cwd) + "'";
  if (opts.elevated) cmd += ' -Verb RunAs';
  if (opts.hidden) cmd += ' -WindowStyle Hidden';
  cmd += ' -PassThru;$p.WaitForExit();exit $p.ExitCode}catch{exit 1}';
  return cmd;
}

/**
 * Build a PowerShell command that reads what a Windows .lnk shortcut points to.
 * Output is JSON: {"target":"...","args":"...","dir":"..."}.
 */
function buildShortcutInfoCommand(lnkPath) {
  return (
    "$ErrorActionPreference='Stop';try{$s=(New-Object -ComObject WScript.Shell).CreateShortcut('" +
    psQuote(lnkPath) +
    "');[pscustomobject]@{target=$s.TargetPath;args=$s.Arguments;dir=$s.WorkingDirectory}|ConvertTo-Json -Compress}catch{exit 1}"
  );
}

/**
 * Recursively find .exe files under a directory.
 * Returns [{ path, name, size, recommended }] sorted by path.
 */
function walkDirForExe(rootDir, opts = {}) {
  const maxDepth = opts.maxDepth != null ? opts.maxDepth : 4;
  const maxResults = opts.maxResults != null ? opts.maxResults : 500;
  const results = [];

  /** True when the folder itself is an npm/Electron project we can launch. */
  function projectEntry(dirPath, displayName) {
    return { path: dirPath, name: displayName || path.basename(dirPath) || dirPath, size: 0, recommended: true, isProject: true };
  }

  // The scanned root itself may be a project (e.g. the void-launcher clone).
  if (isLaunchableProject(readPackageJson(rootDir))) results.push(projectEntry(rootDir));

  function walk(dir, depth) {
    if (depth > maxDepth || results.length >= maxResults) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      return; // unreadable / permission denied - skip quietly
    }
    for (const entry of entries) {
      if (results.length >= maxResults) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        // npm/Electron projects (a cloned launcher repo, a Vite/React app...)
        // are launchable too: report the folder and do not descend into it.
        if (isLaunchableProject(readPackageJson(full))) {
          results.push(projectEntry(full, entry.name));
          continue;
        }
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
        let size = 0;
        try {
          size = fs.statSync(full).size;
        } catch (err) {
          /* ignore */
        }
        results.push({ path: full, name: entry.name, size, recommended: isLikelyGameExe(entry.name) });
      }
    }
  }

  walk(rootDir, 0);
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}

module.exports = {
  parseArgs,
  isLikelyGameExe,
  walkDirForExe,
  stripQuotes,
  psQuote,
  buildPowerShellLaunchCommand,
  buildShortcutInfoCommand,
  readPackageJson,
  isLaunchableProject,
  findBundledElectron,
  resolveFolderTarget,
  findElectronProjectRoot,
  SKIP_DIRS,
};
