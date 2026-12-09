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
]);

/** File names that look like installers/uninstallers/tools rather than games. */
const JUNK_EXE_RE = /(unins\d*|uninstall|setup|install|update|crash|error|report|redist|vcredist|dotnet|eula)/i;

/** True when an .exe file name looks like an actual game (not an installer/uninstaller). */
function isLikelyGameExe(fileName) {
  return !JUNK_EXE_RE.test(fileName);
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
  if (opts.elevated) cmd += " -Verb RunAs";
  if (opts.hidden) cmd += " -WindowStyle Hidden";
  cmd += " -PassThru;$p.WaitForExit();exit $p.ExitCode}catch{exit 1}";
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
  SKIP_DIRS,
};
