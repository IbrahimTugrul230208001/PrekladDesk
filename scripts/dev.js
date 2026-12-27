const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const electronPath = require('electron');

const ROOT = path.resolve(__dirname, '..');
const WATCH_TARGETS = [
  { dir: path.join(ROOT, 'src'), filter: (name) => name === 'main.js' || name === 'preload.js' },
  { dir: path.join(ROOT, 'src', 'db'), filter: (name) => name.endsWith('.js') },
  { dir: path.join(ROOT, 'db'), filter: (name) => name.endsWith('.sql') }
];

let child = null;
let restarting = false;
let shuttingDown = false;
let debounceTimer = null;
const watchers = [];

function startElectron() {
  restarting = false;
  child = spawn(electronPath, ['.'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_DEV_WATCH: '1'
    }
  });

  child.on('exit', (code) => {
    child = null;
    if (shuttingDown) return;
    if (restarting) {
      startElectron();
      return;
    }
    cleanupWatchers();
    process.exit(code ?? 0);
  });
}

function scheduleRestart(changedPath) {
  if (shuttingDown) return;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    console.log(`[dev] Main/DB file changed (${changedPath}) — restarting Electron...`);
    restarting = true;
    if (child) {
      child.kill('SIGTERM');
    } else {
      startElectron();
    }
  }, 150);
}

function startWatchers() {
  for (const target of WATCH_TARGETS) {
    if (!fs.existsSync(target.dir)) continue;
    const watcher = fs.watch(target.dir, (_eventType, filename) => {
      if (!filename) return;
      if (!target.filter(filename)) return;
      scheduleRestart(path.relative(ROOT, path.join(target.dir, filename)));
    });
    watchers.push(watcher);
  }
}

function cleanupWatchers() {
  clearTimeout(debounceTimer);
  for (const w of watchers) {
    try {
      w.close();
    } catch {
      // ignore
    }
  }
  watchers.length = 0;
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  cleanupWatchers();
  if (child) {
    child.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('[dev] Watching for changes (UI live-reloads, main/DB auto-restarts)...');
startWatchers();
startElectron();
