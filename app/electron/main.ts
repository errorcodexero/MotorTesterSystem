import { app, BrowserWindow, dialog, ipcMain, Menu, net } from 'electron';
import * as path from 'node:path';
import { RobotConnectionRequiredError, RobotDeployer, robotJarPath } from './deploy';
import { MotorTesterConnection, SUPPORTED_PROTOCOL_VERSION } from './networktables';

interface ApiMotor {
  id?: number | string;
  name: string;
  number?: number;
  active?: boolean;
}

const XEROCONNECT_URL = 'https://www.xeroconnect.org';
let accessToken = '';
const networkTables = new MotorTesterConnection(
  (connection) => broadcast('nt:connection', connection),
  (status) => broadcast('nt:status', status),
);

async function apiRequest(pathname: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (init.body) {
    headers.set('Content-Type', 'application/json');
  }
  // Chromium's network stack, unlike Node's fetch, can complete a server's incomplete
  // certificate chain, which www.xeroconnect.org currently needs.
  const response = await net.fetch(`${XEROCONNECT_URL}${pathname}`, {
    ...init,
    headers,
    credentials: 'omit',
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `XeroConnect request failed (${response.status})`);
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

function broadcast(channel: string, value: unknown) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  }
}

const SIMULATOR_ADDRESS = '127.0.0.1';
const ROBOT_ADDRESS = '172.22.11.2';
const deployer = new RobotDeployer(
  () => networkTables.getConnection(),
  ROBOT_ADDRESS,
  robotJarPath(
    app.isPackaged,
    app.getAppPath(),
    app.getPath('exe'),
    process.env.PORTABLE_EXECUTABLE_DIR,
  ),
);

async function deployRobotCode() {
  try {
    await deployer.deploy();
    await dialog.showMessageBox({
      type: 'info',
      title: 'Deploy Robot Code',
      message: 'Robot code deployed.',
      detail: 'Restart the robot program to run the new code.',
    });
  } catch (error) {
    await dialog.showMessageBox({
      type: error instanceof RobotConnectionRequiredError ? 'info' : 'error',
      title: 'Deploy Robot Code',
      message: error instanceof RobotConnectionRequiredError
        ? error.message
        : 'Robot code deployment failed.',
      detail: error instanceof RobotConnectionRequiredError ? undefined : String(error),
    });
  }
}

function connectTo(address: string) {
  networkTables.connect(address);
  buildMenu();
}

function buildMenu() {
  const address = networkTables.getConnection().address;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        {
          label: 'Connect to Simulator',
          type: 'radio',
          checked: address === SIMULATOR_ADDRESS,
          click: () => connectTo(SIMULATOR_ADDRESS),
        },
        {
          label: 'Connect to Robot',
          type: 'radio',
          checked: address === ROBOT_ADDRESS,
          click: () => connectTo(ROBOT_ADDRESS),
        },
        { type: 'separator' },
        {
          label: 'Deploy Robot Code',
          click: () => { void deployRobotCode(); },
        },
      ],
    },
  ]));
}
function createWindow() {
  connectTo(ROBOT_ADDRESS);
  const window = new BrowserWindow({
    width: 1100,
    height: 760,
    title: `XeroTest (protocol ${SUPPORTED_PROTOCOL_VERSION})`,
    icon: path.join(
      app.getAppPath(),
      'public',
      process.platform === 'win32' ? 'motor-tester.ico' : 'motor-tester.png',
    ),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.on('page-title-updated', (event) => event.preventDefault());
  const devUrl = process.argv.includes('--dev')
    ? 'http://localhost:4200'
    : `file://${path.join(__dirname, '..', 'dist', 'motor-tester-app', 'browser', 'index.html')}`;

  window.loadURL(devUrl);
  window.webContents.on('did-finish-load', () => {
    window.webContents.send('nt:status', networkTables.getStatus());
    window.webContents.send('nt:connection', networkTables.getConnection());
  });
}

app.whenReady().then(createWindow);
app.on('before-quit', () => networkTables.dispose());
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('api:login', async (_event, email: string, password: string) => {
  const response = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  accessToken = response.access_token;
  return { user: response.user };
});

ipcMain.handle('api:list-motors', async () => {
  const response = await apiRequest('/api/motors');
  return (Array.isArray(response) ? response : response.items ?? []) as ApiMotor[];
});

ipcMain.handle('api:new-motor', async () => {
  const response = await apiRequest('/api/motors/next', { method: 'POST' });
  return response.motor ?? response;
});

ipcMain.handle(
  'api:submit-result',
  async (_event, motorName: string, csvRows: string[], testedAt: string) => {
    return apiRequest('/api/motors/test-results', {
      method: 'POST',
      body: JSON.stringify({
        motorName,
        testedAt,
        csvRows,
      }),
    });
  },
);

ipcMain.handle('nt:start', (_event, motorName: string, requestId: string) => {
  networkTables.start(motorName, requestId);
});
ipcMain.handle('nt:get-status', () => networkTables.getStatus());
ipcMain.handle('nt:get-connection', () => networkTables.getConnection());
