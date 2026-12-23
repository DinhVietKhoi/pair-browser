const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pairReact', {
  on: (fn) => {
    const listen = (_e, text) => fn(text);
    ipcRenderer.on('react:in', listen);
    return () => ipcRenderer.off('react:in', listen);
  },
  send: (text) => ipcRenderer.send('react:out', text),
  ready: () => ipcRenderer.send('react:ready')
});
