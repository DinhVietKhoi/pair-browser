const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pair', {
  on: (name, fn) => ['notice', 'find', 'found', 'thumb', 'panel', 'translate'].includes(name) && ipcRenderer.on(name, (_e, data) => fn(data)),
  mac: process.platform === 'darwin',
  cmd: (name, args) => ipcRenderer.invoke('cmd', name, args),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onFocusUrl: (fn) => ipcRenderer.on('focus-url', (_e, text) => fn(text))
});
