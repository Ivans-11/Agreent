const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('agreement', {
  request: (id, method, params) => ipcRenderer.invoke('engine:request', id, method, params),
  onEvent: (callback) => {
    const handler = (_event, value) => callback(value);
    ipcRenderer.on('engine:event', handler);
    return () => ipcRenderer.removeListener('engine:event', handler);
  },
  pickFile: (requestId) => ipcRenderer.invoke('files:pick', requestId),
  importDroppedFile: (file, requestId) =>
    ipcRenderer.invoke('files:drop', webUtils.getPathForFile(file), requestId),
  pickPdfPages: (pages, requestId) => ipcRenderer.invoke('files:pdf-pages', pages, requestId),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (value) => ipcRenderer.invoke('settings:save', value),
  listWindows: () => ipcRenderer.invoke('windows:list'),
  captureWindow: (id) => ipcRenderer.invoke('windows:capture', id),
  bindWindow: (id, allowScroll) => ipcRenderer.invoke('windows:bind', id, allowScroll),
  exportReport: (content) => ipcRenderer.invoke('report:export', content),
});
