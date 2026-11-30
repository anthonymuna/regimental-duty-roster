const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { createUpdater } = require('./src/updates');

const dataFile = () => path.join(app.getPath('userData'), 'roster-data.json');
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650,
    title: 'Regimental Duty Roster',
    backgroundColor: '#f4f5f0',
    show: !process.env.ROSTER_SMOKE_TEST || !!process.env.ROSTER_SCREENSHOT,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  if (process.env.ROSTER_SMOKE_TEST) {
    win.webContents.on('console-message', (e, ...args) => { const m = typeof e.message === 'string' ? e.message : args[1]; console.log('[renderer]', m); });
    win.webContents.once('did-finish-load', async () => {
      try {
        const r = await win.webContents.executeJavaScript(`new Promise(res => setTimeout(() => res(window.__smoke ? window.__smoke() : 'no smoke hook'), 1500))`);
        console.log('SMOKE RESULT:', JSON.stringify(r));
        if (process.env.ROSTER_SCREENSHOT) {
          for (const tab of (process.env.ROSTER_TABS || 'roster').split(',')) {
            await win.webContents.executeJavaScript(`document.querySelector('nav button[data-tab="${tab}"]').click()`);
            await new Promise(res => setTimeout(res, 500));
            const img = await win.webContents.capturePage();
            fs.writeFileSync(process.env.ROSTER_SCREENSHOT.replace('.png', '-' + tab + '.png'), img.toPNG());
          }
        }
      } catch (err) { console.log('SMOKE ERROR:', err.message); }
      app.quit();
    });
  }
}

ipcMain.handle('data:load', () => {
  try { return JSON.parse(fs.readFileSync(dataFile(), 'utf8')); } catch (e) { return null; }
});
ipcMain.handle('data:save', (e, data) => {
  const f = dataFile(); const tmp = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, f);
  return true;
});
ipcMain.handle('data:path', () => dataFile());
ipcMain.handle('file:save', async (e, { content, defaultName, filters }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters: filters || [{ name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, content);
  return r.filePath;
});
ipcMain.handle('file:open', async (e, { filters }) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: filters || [] });
  if (r.canceled || !r.filePaths.length) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});

const updater = createUpdater(() => win);
ipcMain.handle('update:version', () => app.getVersion());
ipcMain.handle('update:status', () => updater.getStatus());
ipcMain.handle('update:check', () => updater.checkForUpdates());
ipcMain.handle('update:install', () => updater.installUpdate());

app.whenReady().then(() => {
  createWindow();
  win.webContents.once('did-finish-load', () => { updater.checkForUpdates(); });
});
app.on('window-all-closed', () => app.quit());
