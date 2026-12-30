import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'node:path';
import {
  NetworkTables,
  NetworkTablesTypeInfos,
  NetworkTablesTopic,
  NetworkTablesTypes,
} from 'ntcore-ts-client';

interface ApiMotor {
  id?: number | string;
  name: string;
  number?: number;
  active?: boolean;
}

let apiBaseUrl = 'https://www.xeroconnect.org';
let accessToken = '';
let nt: NetworkTables | undefined;
let commandTopic: NetworkTablesTopic<NetworkTablesTypes> | undefined;
let motorNameTopic: NetworkTablesTopic<NetworkTablesTypes> | undefined;

let status = {
  state: 'idle',
  error: '',
  csvRows: [] as string[],
};

async function apiRequest(pathname: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (init.body) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${apiBaseUrl}${pathname}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `XeroConnect request failed (${response.status})`);
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

function sendStatus(window: BrowserWindow) {
  if (!window.isDestroyed()) {
    window.webContents.send('nt:status', status);
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1100,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.argv.includes('--dev')
    ? 'http://localhost:4200'
    : `file://${path.join(__dirname, '..', 'dist', 'motor-tester-app', 'browser', 'index.html')}`;

  window.loadURL(devUrl);
  window.webContents.on('did-finish-load', () => sendStatus(window));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('api:login', async (_event, baseUrl: string, email: string, password: string) => {
  apiBaseUrl = (baseUrl || 'https://www.xeroconnect.org').replace(/\/$/, '');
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
  async (_event, motorName: string, csvRows: string[]) => {
    return apiRequest('/api/motors/test-results', {
      method: 'POST',
      body: JSON.stringify({
        motorName,
        testedAt: new Date().toISOString(),
        csvRows,
      }),
    });
  },
);

ipcMain.handle('nt:configure', async (_event, robotAddress: string) => {
  nt = NetworkTables.getInstanceByURI(robotAddress || '10.14.25.2', 5810);
  const statusTopic = nt.createTopic(
    '/MotorTester/Status',
    NetworkTablesTypeInfos.kString,
    'idle',
  );
  const errorTopic = nt.createTopic(
    '/MotorTester/Error',
    NetworkTablesTypeInfos.kString,
    '',
  );
  const csvTopic = nt.createTopic(
    '/MotorTester/CsvRows',
    NetworkTablesTypeInfos.kStringArray,
    [],
  );
  commandTopic = nt.createTopic(
    '/MotorTester/Command',
    NetworkTablesTypeInfos.kString,
    '',
  );
  motorNameTopic = nt.createTopic(
    '/MotorTester/MotorName',
    NetworkTablesTypeInfos.kString,
    '',
  );

  await commandTopic.publish();
  await motorNameTopic.publish();

  statusTopic.subscribe((value) => {
    status.state = String(value ?? 'idle');
    const window = BrowserWindow.getAllWindows()[0];
    if (window) sendStatus(window);
  });
  errorTopic.subscribe((value) => {
    status.error = String(value ?? '');
    const window = BrowserWindow.getAllWindows()[0];
    if (window) sendStatus(window);
  });
  csvTopic.subscribe((value) => {
    status.csvRows = Array.isArray(value) ? value.map(String) : [];
    const window = BrowserWindow.getAllWindows()[0];
    if (window) sendStatus(window);
  });

  return nt.isRobotConnected();
});

ipcMain.handle('nt:start', async (_event, motorName: string) => {
  if (!commandTopic || !motorNameTopic) {
    throw new Error('Configure the roboRIO address first');
  }
  status = { state: 'running', error: '', csvRows: [] };
  motorNameTopic.setValue(motorName);
  commandTopic.setValue('start');
  const window = BrowserWindow.getAllWindows()[0];
  if (window) sendStatus(window);
  return true;
});

ipcMain.handle('nt:get-status', async () => status);
