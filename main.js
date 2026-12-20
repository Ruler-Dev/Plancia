'use strict';
// Guscio desktop: una finestra sull'interfaccia servita dal piano di controllo,
// che gira dentro questo stesso processo.
const path = require('path');
const { app, BrowserWindow, Menu, Tray, shell, dialog, nativeImage } = require('electron');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

// Packaged apps must keep writable state outside app.asar, including on upgrade.
if (app.isPackaged) {
  process.env.PLANCIA_DATA ||= path.join(app.getPath('userData'), 'data');
  process.env.PLANCIA_AI_ROOT ||= 'C:\\AI';
  app.setAppUserModelId('dev.ruler.plancia');
}

const { startServer, shutdown } = require('./server/index');
const runner = require('./server/runner');
const cfg = require('./server/config');
const ICON = path.join(__dirname, 'ui', 'icon.png');
let win = null, tray = null, quitting = false;

function createWindow(url) {
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 900, minHeight: 600,
    backgroundColor: '#000000', title: 'Plancia', icon: ICON, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Solo la pagina di controllo può parlare al suo server. I due frame
  // srcdoc usano esclusivamente risorse incorporate e non ricevono permessi.
  const ses = win.webContents.session;
  ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, done) => {
    const parent = details.frame?.parent;
    done({ cancel: !!parent || details.resourceType === 'subFrame' || new URL(details.url).origin !== new URL(url).origin });
  });
  win.loadURL(url);
  // I link (console del motore) si aprono nel browser, non dentro l'app.
  const openLink = u => { if (/^https?:\/\//i.test(u)) shell.openExternal(u); };
  win.webContents.setWindowOpenHandler(({ url: u }) => { openLink(u); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (ev, u) => { if (!u.startsWith(url)) { ev.preventDefault(); openLink(u); } });
  win.on('close', (ev) => {
    if (quitting) return;
    if (require('./server/benchmark').busy()) {
      ev.preventDefault(); win.hide(); return;
    }
    const live = ['starting', 'ready'].includes(runner.state.status);
    if (live && !cfg.settings.keepOnExit) {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'question', title: 'Plancia', message: 'A model is running.',
        detail: 'Exiting Plancia stops the server and unloads the model from memory.',
        buttons: ['Minimize to tray', 'Stop and exit', 'Cancel'], defaultId: 0, cancelId: 2,
      });
      if (choice === 2) return ev.preventDefault();
      if (choice === 0) { ev.preventDefault(); win.hide(); return; }
    }
    quitting = true;
  });
  win.on('closed', () => { win = null; app.quit(); });
}

function show() { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }

app.on('second-instance', show);
app.on('before-quit', () => { quitting = true; shutdown(); });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  let url;
  try { ({ url } = await startServer()); }
  catch (e) {
    dialog.showErrorBox('Plancia', e.code === 'EADDRINUSE'
      ? `Port ${e.port} is busy. Check for another instance of Plancia or change uiPort and proxyPort in your data folder.`
      : e.message);
    return app.quit();
  }
  createWindow(url);
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Plancia');
  tray.on('click', show);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Plancia', click: show },
    { label: 'Stop model', click: () => { if (require('./server/benchmark').busy()) { show(); return; } runner.stop(); } },
    { type: 'separator' },
    { label: 'Exit', click: () => { quitting = true; app.quit(); } },
  ]));
});
