'use strict';

/* Unit tests for lib/utils.js of Game Hub.
 * Run: npm test */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  parseArgs,
  isLikelyGameExe,
  walkDirForExe,
  stripQuotes,
  psQuote,
  buildPowerShellLaunchCommand,
  buildShortcutInfoCommand,
} = require('../lib/utils');

// ---- parseArgs ----
assert.deepStrictEqual(parseArgs(''), [], 'parseArgs: empty string');
assert.deepStrictEqual(parseArgs(null), [], 'parseArgs: null');
assert.deepStrictEqual(
  parseArgs('-fullscreen -res 1920 1080'),
  ['-fullscreen', '-res', '1920', '1080'],
  'parseArgs: plain args'
);
assert.deepStrictEqual(
  parseArgs('-path "C:\\My Games\\save" -windowed'),
  ['-path', 'C:\\My Games\\save', '-windowed'],
  'parseArgs: quoted path with spaces'
);
assert.deepStrictEqual(
  parseArgs('  -a   "b c"  '),
  ['-a', 'b c'],
  'parseArgs: extra spaces'
);
console.log('parseArgs OK');

// ---- isLikelyGameExe ----
assert.strictEqual(isLikelyGameExe('MyGame.exe'), true, 'game exe is likely');
assert.strictEqual(isLikelyGameExe('GTAV.exe'), true, 'game exe is likely 2');
assert.strictEqual(isLikelyGameExe('Uninstall.exe'), false, 'uninstaller filtered');
assert.strictEqual(isLikelyGameExe('unins000.exe'), false, 'unins000 filtered');
assert.strictEqual(isLikelyGameExe('setup.exe'), false, 'setup filtered');
assert.strictEqual(isLikelyGameExe('DXSETUP.exe'), false, 'dxsetup filtered');
assert.strictEqual(isLikelyGameExe('vcredist_x64.exe'), false, 'vcredist filtered');
assert.strictEqual(isLikelyGameExe('UnityCrashHandler64.exe'), false, 'crash handler filtered');
assert.strictEqual(isLikelyGameExe('GameUpdater.exe'), false, 'updater filtered');
console.log('isLikelyGameExe OK');

// ---- walkDirForExe ----
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gamehub-test-'));
// GameA/GameA.exe
fs.mkdirSync(path.join(root, 'GameA'));
fs.writeFileSync(path.join(root, 'GameA', 'GameA.exe'), 'x'.repeat(10));
// GameB/Bin/GameB.exe + GameB/Redist/DXSETUP.exe (Redist dir should be skipped)
fs.mkdirSync(path.join(root, 'GameB', 'Bin'), { recursive: true });
fs.mkdirSync(path.join(root, 'GameB', 'Redist'), { recursive: true });
fs.writeFileSync(path.join(root, 'GameB', 'Bin', 'GameB.exe'), 'x'.repeat(20));
fs.writeFileSync(path.join(root, 'GameB', 'Redist', 'DXSETUP.exe'), 'x'.repeat(5));
// not-an-exe file
fs.writeFileSync(path.join(root, 'readme.txt'), 'hi');
// deep beyond maxDepth
fs.mkdirSync(path.join(root, 'a', 'b', 'c', 'd', 'e'), { recursive: true });
fs.writeFileSync(path.join(root, 'a', 'b', 'c', 'd', 'e', 'TooDeep.exe'), 'x');

const res = walkDirForExe(root);
assert.strictEqual(res.length, 2, 'should find exactly 2 exes (Redist skipped, too deep skipped, txt ignored), got ' + res.length);
const gameA = res.find((r) => r.name === 'GameA.exe');
const gameB = res.find((r) => r.name === 'GameB.exe');
assert.ok(gameA, 'GameA.exe found');
assert.ok(gameB, 'GameB.exe found');
assert.strictEqual(gameA.recommended, true, 'GameA recommended');
assert.strictEqual(gameA.size, 10, 'GameA size');
assert.strictEqual(gameB.recommended, true, 'GameB recommended');
assert.strictEqual(gameB.size, 20, 'GameB size');
// sorted by path
assert.ok(res[0].path.localeCompare(res[1].path) <= 0, 'results sorted by path');

// junk naming flagged not recommended
fs.writeFileSync(path.join(root, 'GameA', 'Uninstall.exe'), 'x'.repeat(7));
const res3 = walkDirForExe(path.join(root, 'GameA'));
const un = res3.find((r) => r.name === 'Uninstall.exe');
assert.strictEqual(un.recommended, false, 'Uninstall.exe not recommended');
console.log('walkDirForExe OK');

fs.rmSync(root, { recursive: true, force: true });

// ---- stripQuotes ----
assert.strictEqual(stripQuotes('"C:\\Games\\My Game\\a.exe"'), 'C:\\Games\\My Game\\a.exe', 'stripQuotes: double quotes');
assert.strictEqual(stripQuotes("'D:/Games/a.exe'"), 'D:/Games/a.exe', 'stripQuotes: single quotes');
assert.strictEqual(stripQuotes('  C:\\Games\\a.exe  '), 'C:\\Games\\a.exe', 'stripQuotes: trims spaces');
assert.strictEqual(stripQuotes('C:\\Games\\a.exe'), 'C:\\Games\\a.exe', 'stripQuotes: plain path untouched');
assert.strictEqual(stripQuotes('"C:\\a.exe'), '"C:\\a.exe', 'stripQuotes: unbalanced quote untouched');
assert.strictEqual(stripQuotes('""'), '', 'stripQuotes: just quotes');
assert.strictEqual(stripQuotes(null), '', 'stripQuotes: null');
console.log('stripQuotes OK');

// ---- psQuote ----
assert.strictEqual(psQuote("C:\\Game's\\a.exe"), "C:\\Game''s\\a.exe", 'psQuote: doubles single quotes');
assert.strictEqual(psQuote('plain'), 'plain', 'psQuote: plain untouched');
console.log('psQuote OK');

// ---- buildPowerShellLaunchCommand ----
{
  const cmd = buildPowerShellLaunchCommand(
    'C:\\Games\\My Game\\A.exe',
    ['-windowed', 'save folder', 'has "quotes"'],
    'C:\\Games\\My Game',
    { elevated: true }
  );
  assert.ok(cmd.indexOf("'C:\\Games\\My Game''s'") === -1, 'admin cmd: sanity');
  assert.ok(cmd.includes("-FilePath 'C:\\Games\\My Game\\A.exe'"), 'admin cmd: quotes exe path');
  assert.ok(cmd.includes('-Verb RunAs'), 'admin cmd: elevation verb');
  assert.ok(cmd.includes("-WorkingDirectory 'C:\\Games\\My Game'"), 'admin cmd: working dir');
  // args wrapped in double quotes for Start-Process, embedded quotes stripped
  assert.ok(cmd.includes("-ArgumentList '\"-windowed\"','\"save folder\"','\"has quotes\"'"), 'admin cmd: arg list');
  assert.ok(cmd.includes('$p.WaitForExit();exit $p.ExitCode'), 'admin cmd: waits and forwards exit code');
  assert.ok(cmd.startsWith("$ErrorActionPreference='Stop';try{"), 'admin cmd: error handling');

  const hidden = buildPowerShellLaunchCommand('D:\\Games\\run.bat', [], 'D:\\Games', { hidden: true });
  assert.ok(hidden.includes('-WindowStyle Hidden'), 'bat cmd: hidden window');
  assert.ok(!hidden.includes('-Verb RunAs'), 'bat cmd: no elevation');
  assert.ok(!hidden.includes('-ArgumentList'), 'bat cmd: no empty arg list');

  const noDir = buildPowerShellLaunchCommand('C:\\a.exe', ['-x'], '');
  assert.ok(!noDir.includes('-WorkingDirectory'), 'cmd: no working dir when empty');
}
console.log('buildPowerShellLaunchCommand OK');

// ---- buildShortcutInfoCommand ----
{
  const cmd = buildShortcutInfoCommand('C:\\Users\\Me\\Desktop\\Game.lnk');
  assert.ok(cmd.includes("CreateShortcut('C:\\Users\\Me\\Desktop\\Game.lnk')"), 'lnk cmd: path quoted');
  assert.ok(cmd.includes('$s.TargetPath'), 'lnk cmd: reads target');
  assert.ok(cmd.includes('ConvertTo-Json -Compress'), 'lnk cmd: json output');
  const tricky = buildShortcutInfoCommand("C:\\Game's\\G.lnk");
  assert.ok(tricky.includes("CreateShortcut('C:\\Game''s\\G.lnk')"), 'lnk cmd: escapes single quote');
}
console.log('buildShortcutInfoCommand OK');

console.log('=== ALL UTILS TESTS PASSED ===');
