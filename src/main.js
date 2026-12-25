const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, powerSaveBlocker, screen } = require('electron');
const { Manager } = require('./core/manager');
const makeApi = require('./api');
const { Stats } = require('./core/stats');
const { Scheduler } = require('./core/scheduler');
const { Web } = require('./core/web');
const { updater } = require('./core/updater');

let win, manager, tray, awake = null, quitting = false;
// A portable .exe unpacks to a temporary folder, so Windows must be pointed at the .exe itself.
const loginItem = { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] };
const boundsFile = () => path.join(manager.dataDir, 'window.json');
function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    // Ignored if the screen it was on is gone.
    const seen = screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 100);
    if (seen) return b;
  } catch { /* first run */ }
  return { width: 1180, height: 760 };
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.restore(); win?.focus(); });
  app.whenReady().then(() => {
    manager = new Manager(process.env.PORTAL_HOST_DATA || app.getPath('userData'));
    Menu.setApplicationMenu(null);
    win = new BrowserWindow({
      ...savedBounds(), minWidth: 760, minHeight: 480, show: false,
      // Windows draws its own buttons over a black bar that matches the app.
      ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: 30 } } : {}), backgroundColor: '#000000', icon: path.join(__dirname, 'ui', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
    });
    const startHidden = process.argv.includes('--hidden');
    win.once('ready-to-show', () => { if (!startHidden) win.show(); });
    win.on('close', () => { try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds())); } catch { /* not important */ } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());

    const dataDir = manager.dataDir;
    const web = new Web(dataDir, { lanAddress: () => manager.lanAddress() });
    // Only an installed copy updates itself.
    const updates = updater({
      app,
      autoUpdater: app.isPackaged ? require('electron-updater').autoUpdater : null,
      onReady: () => { if (!win.isDestroyed()) win.webContents.send('event', 'update', {}); },
    });
    const api = makeApi(manager, {
      updates: {
        ...updates,
        // Saves and stops the servers, installs, and opens the app again.
        install: async () => {
          if (!updates.get().ready) return;
          quitting = true;
          await manager.stopAll();
          await manager.portsClosed();
          require('electron-updater').autoUpdater.quitAndInstall(true, true);
        },
      },
      stats: new Stats(manager),
      scheduler: new Scheduler(manager),
      web,
      pickFiles: async (filters) => (await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters })).filePaths,
      openFolder: (dir) => shell.openPath(dir),
      pickFolder: async () => (await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })).filePaths[0],
      startup: {
        get: () => app.getLoginItemSettings(loginItem).openAtLogin,
        set: (openAtLogin) => app.setLoginItemSettings({ ...loginItem, openAtLogin }),
      },
      trash: (p) => shell.trashItem(p),
    });
    ipcMain.handle('api', async (_e, name, args) => {
      if (!Object.hasOwn(api, name)) return { error: 'Unknown action' };
      try { return { value: await api[name](...args) }; } catch (err) { return { error: err.message }; }
    });
    for (const event of ['log', 'status', 'progress']) {
      manager.on(event, (data) => { web.push(event, data); if (!win.isDestroyed()) win.webContents.send('event', event, data); });
    }
    // The PC must not sleep while a server is up, or while someone away may need to reach it.
    const stayAwake = () => {
      const busy = manager.running().length > 0 || web.reachableFromOutside();
      if (busy && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
      else if (!busy && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
    };
    manager.on('status', stayAwake);
    setInterval(stayAwake, 10000);
    // Take the port back off the router on the way out, without ever holding up quitting for long.
    let unmapped = false;
    app.on('will-quit', (e) => {
      if (unmapped) return;
      e.preventDefault();
      unmapped = true;
      Promise.race([web.close(), new Promise((r) => setTimeout(r, 4000))]).finally(() => app.quit());
    });
    const quit = async () => {
      quitting = true;
      await manager.stopAll();
      await manager.portsClosed();
      app.quit();
    };
    const hide = () => {
      if (!tray) {
        tray = new Tray(path.join(__dirname, 'ui', 'icon.png'));
        tray.setToolTip('Portal Host');
        tray.setContextMenu(Menu.buildFromTemplate([
          { label: 'Open', click: () => win.show() },
          { label: 'Stop servers and quit', click: quit },
        ]));
        tray.on('click', () => win.show());
      }
      win.hide();
    };
    // Windows shutting down: save the worlds first.
    win.on('query-session-end', (e) => { if (manager.running().length) { e.preventDefault(); quit(); } });
    if (startHidden) hide();
    web.apply(api).catch((err) => dialog.showErrorBox('Remote access', err.message));
    for (const s of manager.list()) if (s.autoStart) manager.start(s.id).catch(() => {});
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));

    // Closing the window saves and stops every running server first, unless it is kept in the background.
    win.on('close', async (e) => {
      if (quitting || (!manager.running().length && !web.reachableFromOutside())) return;
      e.preventDefault();
      const running = manager.running().length > 0;
      const { response } = await dialog.showMessageBox(win, { type: 'question', buttons: ['Keep running in the background', running ? 'Stop servers and close' : 'Close', 'Cancel'], defaultId: 0, cancelId: 2,
        message: running ? 'Servers are still running.' : 'Remote access is on.' });
      if (response === 0) hide();
      else if (response === 1) await quit();
    });
  });
  app.on('window-all-closed', () => app.quit());
}
