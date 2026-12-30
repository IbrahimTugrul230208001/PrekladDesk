const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const { createRepository } = require('./db');
const { buildRegistryPdfHtml } = require('./pdf/buildRegistryPdfHtml');

let mainWindow = null;
let repository = null;
let currentUser = null;
let devRendererWatcher = null;

function createAppError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function requireAuth() {
  if (!currentUser) {
    throw createAppError('UNAUTHORIZED', 'Authentication is required.');
  }
  return currentUser;
}

function handleIpc(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      const data = await handler(event, ...args);
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        code: err?.code || 'INTERNAL_ERROR',
        message: err?.message || 'Unexpected error.',
        details: err?.details || null
      };
    }
  });
}

function registerIpcHandlers() {
  // ---------- Auth ----------
  handleIpc('auth:status', () => ({
    hasUsers: repository.hasUsers(),
    authenticated: Boolean(currentUser),
    user: currentUser,
    settings: repository.getSettings(),
    dbInfo: currentUser ? repository.getDatabaseInfo() : null,
    appVersion: app.getVersion()
  }));

  handleIpc('auth:registerFirstUser', (_event, payload) => {
    const user = repository.registerFirstUser(payload || {});
    currentUser = user;
    return {
      user,
      settings: repository.getSettings(),
      dbInfo: repository.getDatabaseInfo()
    };
  });

  handleIpc('auth:login', (_event, payload) => {
    const user = repository.authenticate(payload || {});
    currentUser = user;
    return {
      user,
      settings: repository.getSettings(),
      dbInfo: repository.getDatabaseInfo()
    };
  });

  handleIpc('auth:logout', () => {
    currentUser = null;
    return { authenticated: false };
  });

  handleIpc('auth:changePassword', (_event, payload) => {
    const user = requireAuth();
    return repository.changePassword(user.id, payload || {});
  });

  // ---------- Settings ----------
  handleIpc('settings:get', () => repository.getSettings());

  handleIpc('settings:update', (_event, partial) => {
    if (!currentUser) {
      // Allow language switching on the login / setup screen
      if (partial && typeof partial.language === 'string') {
        return repository.updateSettings({ language: partial.language });
      }
      throw createAppError('UNAUTHORIZED', 'Authentication is required.');
    }
    return repository.updateSettings(partial || {});
  });

  // ---------- Registry Entries ----------
  handleIpc('entries:list', (_event, filters) => {
    requireAuth();
    return repository.listEntries(filters || {});
  });

  handleIpc('entries:listPage', (_event, filters) => {
    requireAuth();
    return repository.listEntriesPage(filters || {});
  });

  handleIpc('entries:get', (_event, id) => {
    requireAuth();
    return repository.getEntryById(id);
  });

  handleIpc('entries:nextNumbers', (_event, dateReceived) => {
    requireAuth();
    return repository.getNextNumbers(dateReceived || null);
  });

  handleIpc('entries:create', (_event, payload) => {
    const user = requireAuth();
    return repository.createEntry(payload, user.id);
  });

  handleIpc('entries:update', (_event, { id, payload }) => {
    const user = requireAuth();
    return repository.updateEntry(id, payload, user.id);
  });

  handleIpc('entries:delete', (_event, id) => {
    requireAuth();
    return repository.deleteEntry(id);
  });

  handleIpc('entries:stats', () => {
    requireAuth();
    return repository.getStats();
  });

  handleIpc('entries:suggestions', () => {
    requireAuth();
    return repository.getAutocompleteSuggestions();
  });

  handleIpc('entries:senderProfile', (_event, senderName) => {
    requireAuth();
    return repository.getSenderProfile(senderName);
  });

  handleIpc('entries:searchSenders', (_event, query) => {
    requireAuth();
    return repository.searchSenderProfiles(query);
  });

  // ---------- Database Utilities ----------
  handleIpc('db:info', () => {
    requireAuth();
    return repository.getDatabaseInfo();
  });

  handleIpc('db:openFolder', () => {
    requireAuth();
    const info = repository.getDatabaseInfo();
    shell.showItemInFolder(info.path);
    return { opened: true };
  });

  handleIpc('db:backup', async () => {
    requireAuth();
    const dateStamp = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(app.getPath('documents'), `registry-backup-${dateStamp}.db`),
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }]
    });

    if (canceled || !filePath) {
      return { canceled: true };
    }

    await repository.backupToFile(filePath);
    return { canceled: false, path: filePath };
  });

  handleIpc('db:exportCsv', async (_event, { filters, headers } = {}) => {
    requireAuth();
    const dateStamp = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(app.getPath('documents'), `registry-export-${dateStamp}.csv`),
      filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }]
    });

    if (canceled || !filePath) {
      return { canceled: true };
    }

    const csv = repository.exportEntriesCsv(filters || {}, headers || null);
    fs.writeFileSync(filePath, csv, 'utf8');
    return { canceled: false, path: filePath };
  });

  handleIpc('db:exportPagePdf', async (_event, payload = {}) => {
    requireAuth();
    const dateStamp = new Date().toISOString().slice(0, 10);
    const pageNum = Number.isInteger(Number(payload.page)) ? Number(payload.page) : 1;
    const defaultName = `PrekladDesk-p${pageNum}-${dateStamp}.pdf`;

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
    });

    if (canceled || !filePath) {
      return { canceled: true };
    }

    const html = buildRegistryPdfHtml({
      title: payload.title,
      subtitle: payload.subtitle,
      exportedAt: payload.exportedAt,
      pageSummary: payload.pageSummary,
      filterSummary: payload.filterSummary,
      columns: Array.isArray(payload.columns) ? payload.columns : [],
      rows: Array.isArray(payload.rows) ? payload.rows : []
    });

    const printWin = new BrowserWindow({
      show: false,
      width: 1200,
      height: 800,
      webPreferences: {
        sandbox: true,
        javascript: false,
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    try {
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      const pdfBuffer = await printWin.webContents.printToPDF({
        pageSize: 'A4',
        landscape: true,
        printBackground: true,
        margins: {
          top: 0.4,
          bottom: 0.4,
          left: 0.4,
          right: 0.4
        }
      });
      fs.writeFileSync(filePath, pdfBuffer);
      return { canceled: false, path: filePath };
    } finally {
      if (!printWin.isDestroyed()) {
        printWin.destroy();
      }
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#f7f6f2',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    title: 'PrekladDesk',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    mainWindow.removeMenu();
  }

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function setupDevRendererReload() {
  if (process.env.ELECTRON_DEV_WATCH !== '1' || app.isPackaged) return;

  const rendererDir = path.join(__dirname, 'renderer');
  let timer = null;

  devRendererWatcher = fs.watch(rendererDir, (_eventType, filename) => {
    if (!filename || !/\.(html|css|js)$/i.test(filename)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        console.log(`[dev] UI file changed (src/renderer/${filename}) — reloading window...`);
        mainWindow.webContents.reloadIgnoringCache();
      }
    }, 120);
  });
}

app.whenReady().then(() => {
  const dbPath =
    process.env.REGISTRY_DB_PATH || path.join(app.getPath('userData'), 'registry.db');
  const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');

  repository = createRepository({ dbPath, schemaPath });
  registerIpcHandlers();
  createWindow();
  setupDevRendererReload();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  if (devRendererWatcher) {
    devRendererWatcher.close();
    devRendererWatcher = null;
  }
  if (repository) {
    repository.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
