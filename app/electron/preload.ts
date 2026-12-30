import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('motorTester', {
  login: (email: string, password: string) =>
    ipcRenderer.invoke('api:login', email, password),
  listMotors: () => ipcRenderer.invoke('api:list-motors'),
  newMotor: () => ipcRenderer.invoke('api:new-motor'),
  submitResult: (motorName: string, csvRows: string[], testedAt: string) =>
    ipcRenderer.invoke('api:submit-result', motorName, csvRows, testedAt),
  startTest: (motorName: string, requestId: string) =>
    ipcRenderer.invoke('nt:start', motorName, requestId),
  getStatus: () => ipcRenderer.invoke('nt:get-status'),
  getConnection: () => ipcRenderer.invoke('nt:get-connection'),
  onConnection: (callback: (connection: unknown) => void) => {
    const listener = (_event: unknown, connection: unknown) => callback(connection);
    ipcRenderer.on('nt:connection', listener);
    return () => ipcRenderer.removeListener('nt:connection', listener);
  },
  onStatus: (callback: (status: unknown) => void) => {
    const listener = (_event: unknown, status: unknown) => callback(status);
    ipcRenderer.on('nt:status', listener);
    return () => ipcRenderer.removeListener('nt:status', listener);
  },
});
