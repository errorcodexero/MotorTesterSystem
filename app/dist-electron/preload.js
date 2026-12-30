"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('motorTester', {
    login: (email, password) => electron_1.ipcRenderer.invoke('api:login', email, password),
    listMotors: () => electron_1.ipcRenderer.invoke('api:list-motors'),
    newMotor: () => electron_1.ipcRenderer.invoke('api:new-motor'),
    submitResult: (motorName, csvRows, testedAt) => electron_1.ipcRenderer.invoke('api:submit-result', motorName, csvRows, testedAt),
    startTest: (motorName, requestId) => electron_1.ipcRenderer.invoke('nt:start', motorName, requestId),
    getStatus: () => electron_1.ipcRenderer.invoke('nt:get-status'),
    getConnection: () => electron_1.ipcRenderer.invoke('nt:get-connection'),
    onConnection: (callback) => {
        const listener = (_event, connection) => callback(connection);
        electron_1.ipcRenderer.on('nt:connection', listener);
        return () => electron_1.ipcRenderer.removeListener('nt:connection', listener);
    },
    onStatus: (callback) => {
        const listener = (_event, status) => callback(status);
        electron_1.ipcRenderer.on('nt:status', listener);
        return () => electron_1.ipcRenderer.removeListener('nt:status', listener);
    },
});
//# sourceMappingURL=preload.js.map