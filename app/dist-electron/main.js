"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("node:path"));
const deploy_1 = require("./deploy");
const networktables_1 = require("./networktables");
const XEROCONNECT_URL = 'https://www.xeroconnect.org';
let accessToken = '';
const networkTables = new networktables_1.MotorTesterConnection((connection) => broadcast('nt:connection', connection), (status) => broadcast('nt:status', status));
async function apiRequest(pathname, init = {}) {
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
    const response = await electron_1.net.fetch(`${XEROCONNECT_URL}${pathname}`, {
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
function broadcast(channel, value) {
    for (const window of electron_1.BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed())
            window.webContents.send(channel, value);
    }
}
const SIMULATOR_ADDRESS = '127.0.0.1';
const ROBOT_ADDRESS = '172.22.11.2';
const deployer = new deploy_1.RobotDeployer(() => networkTables.getConnection(), ROBOT_ADDRESS, (0, deploy_1.robotJarPath)(electron_1.app.isPackaged, electron_1.app.getAppPath(), electron_1.app.getPath('exe'), process.env.PORTABLE_EXECUTABLE_DIR));
async function deployRobotCode() {
    try {
        await deployer.deploy();
        await electron_1.dialog.showMessageBox({
            type: 'info',
            title: 'Deploy Robot Code',
            message: 'Robot code deployed.',
            detail: 'Restart the robot program to run the new code.',
        });
    }
    catch (error) {
        await electron_1.dialog.showMessageBox({
            type: error instanceof deploy_1.RobotConnectionRequiredError ? 'info' : 'error',
            title: 'Deploy Robot Code',
            message: error instanceof deploy_1.RobotConnectionRequiredError
                ? error.message
                : 'Robot code deployment failed.',
            detail: error instanceof deploy_1.RobotConnectionRequiredError ? undefined : String(error),
        });
    }
}
function connectTo(address) {
    networkTables.connect(address);
    buildMenu();
}
function buildMenu() {
    const address = networkTables.getConnection().address;
    electron_1.Menu.setApplicationMenu(electron_1.Menu.buildFromTemplate([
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
    const window = new electron_1.BrowserWindow({
        width: 1100,
        height: 760,
        title: `XeroTest (protocol ${networktables_1.SUPPORTED_PROTOCOL_VERSION})`,
        icon: path.join(electron_1.app.getAppPath(), 'public', process.platform === 'win32' ? 'motor-tester.ico' : 'motor-tester.png'),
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
electron_1.app.whenReady().then(createWindow);
electron_1.app.on('before-quit', () => networkTables.dispose());
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin')
        electron_1.app.quit();
});
electron_1.ipcMain.handle('api:login', async (_event, email, password) => {
    const response = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
    });
    accessToken = response.access_token;
    return { user: response.user };
});
electron_1.ipcMain.handle('api:list-motors', async () => {
    const response = await apiRequest('/api/motors');
    return (Array.isArray(response) ? response : response.items ?? []);
});
electron_1.ipcMain.handle('api:new-motor', async () => {
    const response = await apiRequest('/api/motors/next', { method: 'POST' });
    return response.motor ?? response;
});
electron_1.ipcMain.handle('api:submit-result', async (_event, motorName, csvRows, testedAt) => {
    return apiRequest('/api/motors/test-results', {
        method: 'POST',
        body: JSON.stringify({
            motorName,
            testedAt,
            csvRows,
        }),
    });
});
electron_1.ipcMain.handle('nt:start', (_event, motorName, requestId) => {
    networkTables.start(motorName, requestId);
});
electron_1.ipcMain.handle('nt:get-status', () => networkTables.getStatus());
electron_1.ipcMain.handle('nt:get-connection', () => networkTables.getConnection());
