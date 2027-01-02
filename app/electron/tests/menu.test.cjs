const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('File menu warns when deployment is selected without a connected roboRIO', async () => {
  let menu;
  let windowOptions;
  let titleUpdated;
  const messages = [];
  class Connection {
    connect(address) { this.connection = { address, connected: address === '127.0.0.1' }; }
    getConnection() { return this.connection ?? { address: '', connected: false }; }
    getStatus() { return {}; }
    dispose() {}
  }
  class Window {
    static getAllWindows() { return []; }
    constructor(options) {
      windowOptions = options;
      this.webContents = { on() {}, send() {} };
    }
    on(event, handler) { if (event === 'page-title-updated') titleUpdated = handler; }
    loadURL() {}
  }
  const electron = {
    app: {
      isPackaged: false,
      getAppPath: () => process.cwd(),
      getPath: () => process.execPath,
      whenReady: () => Promise.resolve(),
      on() {},
    },
    BrowserWindow: Window,
    dialog: { showMessageBox: async (message) => { messages.push(message); } },
    ipcMain: { handle() {} },
    Menu: {
      buildFromTemplate: (template) => template,
      setApplicationMenu: (template) => { menu = template; },
    },
  };
  const load = Module._load;
  Module._load = function (request, parent, ...args) {
    if (request === 'electron') return electron;
    if (request === './networktables' && parent?.filename.endsWith(`${require('node:path').sep}main.js`)) {
      return { MotorTesterConnection: Connection, SUPPORTED_PROTOCOL_VERSION: '7.4' };
    }
    return load.call(this, request, parent, ...args);
  };
  try {
    require('../../dist-electron/main');
  } finally {
    Module._load = load;
  }
  await new Promise(setImmediate);
  assert.equal(windowOptions.title, 'XeroTest (protocol 7.4)');
  let prevented = false;
  titleUpdated({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  const item = (name) => menu[0].submenu.find((entry) => entry.label === name);
  item('Deploy Robot Code').click();
  await new Promise(setImmediate);
  assert.match(messages.pop().message, /only be deployed when connected to a roboRIO/i);

  item('Connect to Simulator').click();
  item('Deploy Robot Code').click();
  await new Promise(setImmediate);
  assert.match(messages.pop().message, /only be deployed when connected to a roboRIO/i);
});
