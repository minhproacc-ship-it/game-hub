'use strict';

/* Unit tests for lib/utils.js of Game Hub.
 * Run: npm test */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs, isLikelyGameExe, walkDirForExe } = require('../lib/utils');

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
console.log('=== ALL UTILS TESTS PASSED ===');
