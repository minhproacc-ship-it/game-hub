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
  readPackageJson,
  isLaunchableProject,
  findBundledElectron,
  resolveFolderTarget,
  findElectronProjectRoot,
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

// ---- framework exes are never "the game" ----
assert.strictEqual(isLikelyGameExe('electron.exe'), false, 'electron.exe is a runtime, not recommended');
assert.strictEqual(isLikelyGameExe('node.exe'), false, 'node.exe is a runtime, not recommended');
assert.strictEqual(isLikelyGameExe('JavaW.exe'), false, 'javaw.exe is a runtime, not recommended');
assert.strictEqual(isLikelyGameExe('MyGame.exe'), true, 'regular game still recommended');
console.log('framework exe filter OK');

// ---- npm / Electron project helpers ----
const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gamehub-proj-'));

// void-launcher-like Electron project: package.json (main + start) + local electron
const VL = path.join(root2, 'void-launcher');
fs.mkdirSync(path.join(VL, 'node_modules', 'electron', 'dist'), { recursive: true });
fs.writeFileSync(path.join(VL, 'package.json'), JSON.stringify({
  name: 'void-launcher',
  productName: 'Void Launcher',
  main: 'src/main/index.js',
  scripts: { start: 'electron .', dev: 'vite' },
}));
const VL_ELECTRON = path.join(VL, 'node_modules', 'electron', 'dist', 'electron.exe');
fs.writeFileSync(VL_ELECTRON, 'runtime');
// a decoy exe deep inside node_modules (must be skipped by the scanner)
fs.mkdirSync(path.join(VL, 'node_modules', 'esbuild', 'bin'), { recursive: true });
fs.writeFileSync(path.join(VL, 'node_modules', 'esbuild', 'bin', 'esbuild.exe'), 'tool');

// plain game folder with one obvious exe
const FOLDER_GAME = path.join(root2, 'NeonDrift');
fs.mkdirSync(FOLDER_GAME);
fs.writeFileSync(path.join(FOLDER_GAME, 'NeonDrift.exe'), 'game');

// folder with an exe named differently - ambiguous (two exes)
const AMBIG = path.join(root2, 'Ambiguous');
fs.mkdirSync(AMBIG);
fs.writeFileSync(path.join(AMBIG, 'a.exe'), 'a');
fs.writeFileSync(path.join(AMBIG, 'b.exe'), 'b');

// folder with nothing inside
const EMPTY = path.join(root2, 'Empty');
fs.mkdirSync(EMPTY);

// npm-only project (no local electron, has start script)
const NPM_PROJ = path.join(root2, 'plain-npm');
fs.mkdirSync(NPM_PROJ);
fs.writeFileSync(path.join(NPM_PROJ, 'package.json'), JSON.stringify({
  name: 'plain-npm',
  scripts: { start: 'node server.js' },
}));

// readPackageJson / isLaunchableProject
const vlPkg = readPackageJson(VL);
assert.ok(vlPkg && vlPkg.name === 'void-launcher', 'readPackageJson: parses the project');
assert.strictEqual(readPackageJson(EMPTY), null, 'readPackageJson: missing file is null');
assert.strictEqual(isLaunchableProject(vlPkg), true, 'isLaunchableProject: main + start');
assert.strictEqual(isLaunchableProject({ name: 'x' }), false, 'isLaunchableProject: nothing to run');
assert.strictEqual(isLaunchableProject(null), false, 'isLaunchableProject: null');
assert.strictEqual(isLaunchableProject({ scripts: { start: 'x' } }), true, 'isLaunchableProject: start script');
console.log('readPackageJson / isLaunchableProject OK');

// findBundledElectron
assert.strictEqual(findBundledElectron(VL), VL_ELECTRON, 'findBundledElectron: finds electron.exe');
assert.strictEqual(findBundledElectron(NPM_PROJ), null, 'findBundledElectron: none installed');

// resolveFolderTarget - the void-launcher scenario
{
  const r = resolveFolderTarget(VL);
  assert.ok(r, 'resolveFolderTarget: electron project resolves');
  assert.strictEqual(r.kind, 'electron-project', 'resolveFolderTarget: kind electron-project');
  assert.strictEqual(r.projectRoot, VL, 'resolveFolderTarget: project root');
  assert.strictEqual(r.electronExe, VL_ELECTRON, 'resolveFolderTarget: bundled electron exe');

  const npmR = resolveFolderTarget(NPM_PROJ);
  assert.ok(npmR, 'resolveFolderTarget: npm project resolves');
  assert.strictEqual(npmR.kind, 'npm-start', 'resolveFolderTarget: kind npm-start');

  const exeR = resolveFolderTarget(FOLDER_GAME);
  assert.ok(exeR, 'resolveFolderTarget: folder with game exe resolves');
  assert.strictEqual(exeR.kind, 'exe', 'resolveFolderTarget: kind exe');
  assert.strictEqual(exeR.exePath, path.join(FOLDER_GAME, 'NeonDrift.exe'), 'resolveFolderTarget: exe path');

  // folder whose exe is named exactly like it wins over other exes
  const MIXED = path.join(root2, 'CoolGame');
  fs.mkdirSync(MIXED);
  fs.writeFileSync(path.join(MIXED, 'CoolGame.exe'), 'main');
  fs.writeFileSync(path.join(MIXED, 'helper.exe'), 'helper');
  const mixR = resolveFolderTarget(MIXED);
  assert.strictEqual(mixR.exePath, path.join(MIXED, 'CoolGame.exe'), 'resolveFolderTarget: prefers folder-named exe');

  assert.strictEqual(resolveFolderTarget(AMBIG), null, 'resolveFolderTarget: ambiguous folder is null');
  assert.strictEqual(resolveFolderTarget(EMPTY), null, 'resolveFolderTarget: empty folder is null');
  assert.strictEqual(resolveFolderTarget(path.join(VL, 'nope')), null, 'resolveFolderTarget: missing dir is null');
  assert.strictEqual(resolveFolderTarget(VL_ELECTRON), null, 'resolveFolderTarget: a file is not a folder');
}
console.log('resolveFolderTarget OK');

// findElectronProjectRoot - electron.exe picked out of node_modules
{
  const r = findElectronProjectRoot(VL_ELECTRON);
  assert.strictEqual(r, VL, 'findElectronProjectRoot: finds the project above node_modules');

  // electron.exe elsewhere, no project around -> null
  const LONE = path.join(root2, 'lone');
  fs.mkdirSync(LONE);
  fs.writeFileSync(path.join(LONE, 'electron.exe'), 'x');
  assert.strictEqual(findElectronProjectRoot(path.join(LONE, 'electron.exe')), null, 'findElectronProjectRoot: lone electron -> null');

  // project that sits directly around the binary (no node_modules)
  const AROUND = path.join(root2, 'wrapped');
  fs.mkdirSync(AROUND);
  fs.writeFileSync(path.join(AROUND, 'package.json'), JSON.stringify({ name: 'w', main: 'index.js' }));
  fs.mkdirSync(path.join(AROUND, 'bin'));
  fs.writeFileSync(path.join(AROUND, 'bin', 'electron.exe'), 'x');
  assert.strictEqual(findElectronProjectRoot(path.join(AROUND, 'bin', 'electron.exe')), AROUND, 'findElectronProjectRoot: walks up to package.json');
}
console.log('findElectronProjectRoot OK');

// walkDirForExe: node_modules skipped, projects reported
{
  const res = walkDirForExe(root2);
  const names = res.map((r) => r.name);
  // the electron.exe + esbuild.exe inside node_modules must NOT show up
  assert.ok(!res.some((r) => r.path.indexOf('node_modules') !== -1), 'walker: nothing from node_modules');
  assert.ok(!names.includes('esbuild.exe'), 'walker: esbuild.exe skipped');
  // a lone electron.exe outside node_modules is listed but NOT recommended
  const loneElectron = res.find((r) => r.name === 'electron.exe');
  assert.ok(loneElectron && loneElectron.recommended === false, 'walker: lone electron.exe listed but not recommended');
  // NeonDrift.exe (plain game) found
  assert.ok(res.some((r) => r.name === 'NeonDrift.exe'), 'walker: plain game found');
  // void-launcher reported as a project entry
  const proj = res.find((r) => r.isProject && r.path === VL);
  assert.ok(proj, 'walker: void-launcher project entry present');
  // plain-npm is a project too (it has a start script)
  const proj2 = res.find((r) => r.isProject && r.path === NPM_PROJ);
  assert.ok(proj2, 'walker: plain npm project entry present');
  // scanning the project folder itself returns the project, not its node_modules
  const resVL = walkDirForExe(VL);
  assert.strictEqual(resVL.length, 1, 'walker: project root scan returns exactly the project');
  assert.ok(resVL[0].isProject, 'walker: project root scan entry is a project');
  // helper.exe in the ambiguous folder is found and considered a game exe
  const resAmb = walkDirForExe(AMBIG);
  assert.strictEqual(resAmb.length, 2, 'walker: ambiguous folder exes still listed');
}
console.log('walkDirForExe (projects + node_modules skip) OK');

fs.rmSync(root2, { recursive: true, force: true });

console.log('=== ALL UTILS TESTS PASSED ===');
