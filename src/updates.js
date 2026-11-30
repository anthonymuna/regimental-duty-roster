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

  function getStatus() { return Object.assign({ current: app.getVersion() }, status); }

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

  function findAppRoot(dir, depth) {
    if (!dir || depth > 4) return null;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return null; }
    if (names.some(n => n.toLowerCase() === 'resources')) return dir;
    for (const name of names) {
      const p = path.join(dir, name);
      let st; try { st = fs.statSync(p); } catch (e) { continue; }
      if (st.isDirectory()) {
        const hit = findAppRoot(p, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  function psQuote(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }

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
      await new Promise((resolve, reject) => {
        const ps = spawn('powershell.exe', ['-NoProfile', '-Command',
          'Expand-Archive -LiteralPath ' + psQuote(zipPath) + ' -DestinationPath ' + psQuote(extractDir) + ' -Force'],
          { windowsHide: true });
        ps.on('error', reject);
        ps.on('exit', code => code === 0 ? resolve() : reject(new Error('extract ' + code)));
      });
      const sourceDir = findAppRoot(extractDir, 0);
      if (!sourceDir) throw new Error('layout');
      ready = { version: latest, sourceDir, exeName: path.basename(process.execPath) };
      return publish({ state: 'ready', latest, percent: 100, message: 'Ready — restart to install' });
    } catch (e) {
      ready = null;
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
    const log = path.join(os.tmpdir(), 'roster-update-log.txt');
    const script = [
      "$ErrorActionPreference = 'Stop'",
      '$pidToWait = ' + Number(process.pid),
      '$src = ' + psQuote(ready.sourceDir),
      '$dest = ' + psQuote(dest),
      '$exe = ' + psQuote(ready.exeName),
      '$log = ' + psQuote(log),
      'function Log($m) { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + " " + $m) }',
      'try {',
      '  while (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 400 }',
      '  Start-Sleep -Seconds 1',
      '  & robocopy $src $dest /E /R:10 /W:1 /NFL /NDL /NJH /NJS | Out-Null',
      '  if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }',
      '  Start-Process -FilePath (Join-Path $dest $exe)',
      "  Log 'relaunched'",
      '} catch { Log $_.Exception.Message }'
    ].join('\r\n');
    const scriptPath = path.join(os.tmpdir(), 'roster-update-' + process.pid + '.ps1');
    fs.writeFileSync(scriptPath, script, 'utf8');
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
      detached: true, stdio: 'ignore', windowsHide: true
    });
    child.unref();
    setImmediate(() => app.quit());
    return { ok: true };
  }

  return { checkForUpdates, installUpdate, getStatus };
}

module.exports = { createUpdater };
