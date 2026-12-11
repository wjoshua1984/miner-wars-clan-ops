const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('src/main.js boots cleanly and completes createApplication() under mocked Electron', () => {
    const repoRoot = path.resolve(__dirname, '..');
    const script = `
const Module = require('module');
const os = require('os');
const path = require('path');
const fs = require('fs');

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-boot-smoke-'));
const noop = () => {};
const mockWebContents = {
  on: noop,
  once: noop,
  send: noop,
  setMaxListeners: noop,
  setWindowOpenHandler: noop,
  isDestroyed: () => false,
  loadURL: noop,
  insertCSS: noop,
  executeJavaScript: async () => null,
  getURL: () => 'https://app.gomining.com/miner-wars/mining',
  session: {
    webRequest: { onBeforeSendHeaders: noop, onCompleted: noop },
    cookies: { flushStore: async () => {} },
    flushStorageData: noop
  }
};
class MockBrowserWindow {
  constructor() { this.webContents = { ...mockWebContents }; }
  loadFile() {}
  setBrowserView() {}
  setBounds() {}
  on() {}
  once() {}
  show() {}
  focus() {}
  isDestroyed() { return false; }
  getContentBounds() { return { width: 1360, height: 960 }; }
  getSize() { return [1360, 960]; }
}
class MockView {
  constructor() { this.webContents = { ...mockWebContents }; }
  setBounds() {}
  setAutoResize() {}
}
const mockSession = {
  setPermissionRequestHandler: noop,
  setPermissionCheckHandler: noop,
  getUserAgent: () => 'Mozilla/5.0 Electron/33.0.0',
  setUserAgent: noop,
  webRequest: { onBeforeSendHeaders: noop, onCompleted: noop },
  cookies: { flushStore: async () => {}, get: async () => [], set: async () => {} },
  flushStorageData: noop
};
let whenReadyCb = null;
const mockElectron = {
  app: {
    commandLine: { appendSwitch: noop },
    getPath: () => tmpUserData,
    requestSingleInstanceLock: () => true,
    on: noop,
    whenReady: () => ({ then: (cb) => { whenReadyCb = cb; } }),
    quit: noop,
    userAgentFallback: 'Mozilla/5.0'
  },
  BrowserWindow: MockBrowserWindow,
  BrowserView: MockView,
  WebContentsView: MockView,
  Tray: class { setToolTip() {} setContextMenu() {} on() {} },
  Menu: { buildFromTemplate: () => ({}) },
  ipcMain: { handle: noop, on: noop },
  shell: { openExternal: async () => {} },
  powerMonitor: { on: noop },
  Notification: class { show() {} },
  session: {
    defaultSession: { ...mockSession },
    fromPartition: () => ({ ...mockSession })
  },
  safeStorage: { isEncryptionAvailable: () => false }
};

const origLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'electron') return mockElectron;
  return origLoad.apply(this, arguments);
};

require('./src/main.js');
if (whenReadyCb) whenReadyCb();
console.log('BOOT_SMOKE_OK');
setTimeout(() => {
  try { fs.rmSync(tmpUserData, { recursive: true, force: true }); } catch (_) {}
  process.exit(0);
}, 50);
`;
    const res = spawnSync(process.execPath, ['-e', script], { cwd: repoRoot, encoding: 'utf8', timeout: 10000 });
    assert.equal(res.status, 0, `Boot smoke failed:\n${res.stderr}\n${res.stdout}`);
    assert.ok(res.stdout.includes('BOOT_SMOKE_OK'), `Missing BOOT_SMOKE_OK in output:\n${res.stdout}`);
});
