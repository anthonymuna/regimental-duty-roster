'use strict';

// Updates the unzipped win32-x64 folder from this repo's latest GitHub release.
// electron-updater / NSIS is not used: the installed app is the unpacked zip.
// Roster data stays in %APPDATA% and is never copied or deleted here.

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const http = require('http');
const { spawn } = require('child_process');
const { app, dialog } = require('electron');
const core = require('./update-core');
const helper = require('./update-helper');

const UA = 'RegimentalDutyRoster';

function createUpdater(getWindow) {
  let status = { state: 'idle', current: '', latest: '', percent: null, message: '' };
  let busy = false;
  let ready = null; // { version, sourceDir, exeName }

  function publish(patch) {
    status = Object.assign({ current: app.getVersion(), percent: null }, status, patch);
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('update:status', status); } catch (e) { /* window closing */ }
    }
    return status;
  }

  function getStatus() {
    return Object.assign({ current: app.getVersion(), lastUpdate: readLastResult() }, status);
  }

  function request(url, onData, redirects) {
    return new Promise((resolve, reject) => {
      const lib = String(url).startsWith('http:') ? http : https;
      const req = lib.get(url, { headers: { 'User-Agent': UA, Accept: onData ? 'application/octet-stream' : 'application/vnd.github+json' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if ((redirects || 0) > 5) return reject(new Error('redirect'));
          request(new URL(res.headers.location, url).toString(), onData, (redirects || 0) + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('http ' + res.statusCode));
        }
        if (onData) return onData(res, resolve, reject);
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
          catch (e) { reject(e); }
        });
      });
      req.setTimeout(25000, () => req.destroy(new Error('timeout')));
      req.on('error', reject);
    });
  }

  function download(url, dest, onProgress) {
    return request(url, (res, resolve, reject) => {
      const total = Number(res.headers['content-length']) || 0;
      let got = 0;
      const file = fs.createWriteStream(dest);
      res.on('data', chunk => {
        got += chunk.length;
        if (total && onProgress) onProgress(Math.min(100, Math.round(got / total * 100)));
      });
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve(dest)));
      file.on('error', reject);
      res.on('error', reject);
    });
  }

  function userDataDir() {
    try { return app.getPath('userData'); } catch (e) { return path.join(os.homedir(), 'AppData', 'Roaming', 'Regimental Duty Roster'); }
  }
  function logPath() { return path.join(userDataDir(), 'update.log'); }
  function resultPath() { return path.join(userDataDir(), 'update-result.json'); }
  function appendLog(line) {
    try {
      fs.mkdirSync(userDataDir(), { recursive: true });
      fs.appendFileSync(logPath(), new Date().toISOString() + ' ' + line + '\n');
    } catch (e) { /* logging must not break an update */ }
  }
  function readLastResult() {
    try {
      let text = fs.readFileSync(resultPath(), 'utf8');
      if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
      return JSON.parse(text);
    } catch (e) { return null; }
  }

  async function checkForUpdates() {
    if (busy) return getStatus();
    busy = true;
    ready = null;
    publish({ state: 'checking', message: 'Checking for updates…', latest: '', percent: null });
    try {
      const rel = await request(core.LATEST_URL);
      const cmp = core.compareSemver(app.getVersion(), rel && rel.tag_name);
      if (cmp === null) throw new Error('version');
      const latest = String(rel.tag_name);
      if (cmp >= 0) return publish({ state: 'up-to-date', latest, message: 'Up to date' });
      const asset = core.selectZipAsset(rel.assets);
      if (!asset || !asset.browser_download_url) throw new Error('asset');
      publish({ state: 'available', latest, message: 'Update available ' + latest });
      const work = fs.mkdtempSync(path.join(os.tmpdir(), 'roster-update-'));
      const zipPath = path.join(work, asset.name || 'update.zip');
      publish({ state: 'downloading', latest, percent: 0, message: 'Downloading 0%' });
      await download(asset.browser_download_url, zipPath, pct => {
        publish({ state: 'downloading', latest, percent: pct, message: 'Downloading ' + pct + '%' });
      });
      const extractDir = path.join(work, 'extract');
      fs.mkdirSync(extractDir);
      appendLog('download ' + zipPath);
      await new Promise((resolve, reject) => {
        const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
          'Expand-Archive -LiteralPath ' + helper.psQuote(zipPath) + ' -DestinationPath ' + helper.psQuote(extractDir) + ' -Force'],
          { windowsHide: true });
        ps.on('error', reject);
        ps.on('exit', code => code === 0 ? resolve() : reject(new Error('extract ' + code)));
      });
      const exeName = path.basename(process.execPath);
      const sourceDir = helper.findInstallRoot(extractDir, exeName, 0);
      appendLog('extract ' + extractDir + ' -> ' + (sourceDir || 'not found'));
      if (!sourceDir) throw new Error('layout');
      ready = { version: latest, sourceDir, exeName, zipPath };
      return publish({ state: 'ready', latest, percent: 100, message: 'Ready — restart to install' });
    } catch (e) {
      ready = null;
      appendLog('check failed ' + (e && e.message ? e.message : e));
      return publish({ state: 'error', message: core.CHECK_FAILED });
    } finally {
      busy = false;
    }
  }

  async function installUpdate() {
    if (!ready) return { ok: false, message: 'No update is ready' };
    if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) {
      return { ok: false, message: 'Automatic install is for the unzipped win32-x64 folder. Download that zip from the release page once.' };
    }
    const win = getWindow();
    const choice = await dialog.showMessageBox(win || undefined, {
      type: 'question',
      buttons: ['Install & restart', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: 'Install ' + ready.version + ' and restart?',
      detail: 'The app folder is replaced. Your roster file in %APPDATA% is left as it is.'
    });
    if (choice.response !== 0) return { ok: false, cancelled: true };
    const dest = path.dirname(process.execPath);
    const script = helper.buildHelperScript({
      appPid: process.pid,
      sourceDir: ready.sourceDir,
      destDir: dest,
      exeName: ready.exeName,
      logPath: logPath(),
      resultPath: resultPath()
    });
    const scriptPath = path.join(os.tmpdir(), 'roster-update-' + process.pid + '.ps1');
    fs.writeFileSync(scriptPath, script, 'utf8');
    appendLog('helper script ' + scriptPath);
    appendLog('source ' + ready.sourceDir);
    appendLog('dest ' + dest);
    const launch = helper.wmiLaunchCommand(scriptPath);
    appendLog('starting helper outside this process');
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(launch.file, launch.args, { windowsHide: true });
        child.on('error', reject);
        child.on('exit', code => code === 0 ? resolve() : reject(new Error('helper launch exit ' + code)));
      });
    } catch (e) {
      appendLog('helper launch failed ' + e.message);
      return { ok: false, message: 'Could not start the update helper. See update.log' };
    }
    appendLog('helper is running; quitting so it can copy files');
    try {
      fs.writeFileSync(resultPath(), JSON.stringify({ ok: false, pending: true, message: 'helper started', at: new Date().toISOString() }));
    } catch (e) { /* the helper overwrites this */ }
    setTimeout(() => app.quit(), 400);
    return { ok: true };
  }

  return { checkForUpdates, installUpdate, getStatus };
}

module.exports = { createUpdater };
