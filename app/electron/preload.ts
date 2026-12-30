import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('motorTester', {
  login: (baseUrl: string, email: string, password: string) =>
    ipcRenderer.invoke('api:login', baseUrl, email, password),
  listMotors: () => ipcRenderer.invoke('api:list-motors'),
  newMotor: () => ipcRenderer.invoke('api:new-motor'),
  submitResult: (motorName: string, csvRows: string[]) =>
    ipcRenderer.invoke('api:submit-result', motorName, csvRows),
  configureRobot: (robotAddress: string) =>
    ipcRenderer.invoke('nt:configure', robotAddress),
  startTest: (motorName: string) =>
    ipcRenderer.invoke('nt:start', motorName),
  getStatus: () => ipcRenderer.invoke('nt:get-status'),
  onStatus: (callback: (status: unknown) => void) => {
    const listener = (_event: unknown, status: unknown) => callback(status);
    ipcRenderer.on('nt:status', listener);
    return () => ipcRenderer.removeListener('nt:status', listener);
  },
});
