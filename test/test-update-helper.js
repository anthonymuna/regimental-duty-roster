const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const H = require('../src/update-helper');

const layout = fs.mkdtempSync(path.join(os.tmpdir(), 'roster-layout-'));
const nested = path.join(layout, 'outer', 'RegimentalDutyRoster-win32-x64');
fs.mkdirSync(path.join(nested, 'resources'), { recursive: true });
fs.writeFileSync(path.join(nested, 'Regimental Duty Roster.exe'), 'exe');
assert.strictEqual(H.findInstallRoot(layout, 'Regimental Duty Roster.exe', 0), nested);

const deeper = path.join(layout, 'zip', 'wrap', 'inner');
fs.mkdirSync(path.join(deeper, 'resources'), { recursive: true });
fs.writeFileSync(path.join(deeper, 'Regimental Duty Roster.exe'), 'exe');
assert.strictEqual(H.findInstallRoot(path.join(layout, 'zip'), 'Regimental Duty Roster.exe', 0), deeper);

const script = H.buildHelperScript({
  appPid: 4242,
  sourceDir: 'C:\\Duty Roster\\new',
  destDir: 'C:\\Duty Roster\\app',
  exeName: 'Regimental Duty Roster.exe',
  logPath: 'C:\\Users\\A\\AppData\\Roaming\\Regimental Duty Roster\\update.log',
  resultPath: 'C:\\Users\\A\\AppData\\Roaming\\Regimental Duty Roster\\update-result.json'
});
assert(script.includes('$targetPid = 4242'), 'waits on the app pid');
assert(!/\$pid\s*=/.test(script), 'must not assign PowerShell $PID');
assert(script.includes('start `"`"'), 'relaunches with start and an empty title');
assert(script.includes('robocopy.exe'));
assert(script.includes('Regimental Duty Roster\\update.log'));
assert(script.includes('copy failed, relaunching the existing app'));

const launch = H.wmiLaunchCommand('C:\\Temp\\Roster Update\\helper.ps1');
const launched = launch.args.join(' ');
assert.strictEqual(launch.file, 'powershell.exe');
assert(launched.includes('-ExecutionPolicy'));
assert(launched.includes('Bypass'));
assert(launched.includes('Win32_Process'));
assert(launched.includes('C:\\Temp\\Roster Update\\helper.ps1'));

if (process.platform === 'win32') {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'roster-helper-'));
  const src = path.join(work, 'extract', 'RegimentalDutyRoster-win32-x64');
  const dest = path.join(work, 'install');
  fs.mkdirSync(path.join(src, 'resources'), { recursive: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'version.txt'), '1.2.0');
  fs.writeFileSync(path.join(src, 'payload.txt'), '1.3.1');
  fs.writeFileSync(path.join(src, 'relaunch.cmd'), '@echo off\r\necho relaunched> "%~dp0relaunched.txt"\r\n');
  const detected = H.findInstallRoot(path.join(work, 'extract'), 'relaunch.cmd', 0);
  assert.strictEqual(detected, src);
  const log = path.join(work, 'update.log');
  const result = path.join(work, 'update-result.json');
  const scriptPath = path.join(work, 'helper.ps1');
  fs.writeFileSync(scriptPath, H.buildHelperScript({
    appPid: 2147483646,
    sourceDir: src,
    destDir: dest,
    exeName: 'relaunch.cmd',
    logPath: log,
    resultPath: result
  }));
  const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    timeout: 60000, encoding: 'utf8'
  });
  const logged = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  const detail = (run.stdout || '') + (run.stderr || '') + '\n' + logged;
  assert.strictEqual(run.status, 0, detail);
  assert(fs.existsSync(path.join(dest, 'payload.txt')), 'payload was not copied\n' + detail);
  assert.strictEqual(fs.readFileSync(path.join(dest, 'payload.txt'), 'utf8'), '1.3.1');
  assert.strictEqual(fs.readFileSync(path.join(dest, 'version.txt'), 'utf8'), '1.2.0');
  assert(fs.existsSync(path.join(dest, 'relaunched.txt')), 'relaunch command did not run');
  let resultText = fs.readFileSync(result, 'utf8');
  if (resultText.charCodeAt(0) === 0xFEFF) resultText = resultText.slice(1);
  const outcome = JSON.parse(resultText);
  assert.strictEqual(outcome.ok, true, outcome.message);
  assert(logged.includes('helper start'));
  assert(logged.includes('copy ok'));
  assert(logged.includes('relaunch command issued'));
  console.log('windows helper flow passed');
} else {
  console.log('helper script checks passed (live Windows run is in CI)');
}
