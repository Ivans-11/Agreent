const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('agreement', {
  shell: {
    get: () => ipcRenderer.invoke('shell:get'),
    menu: (open) => ipcRenderer.invoke('shell:menu', open),
    open: (action) => ipcRenderer.invoke('shell:open', action),
    hide: () => ipcRenderer.invoke('shell:hide'),
    expand: (value) => ipcRenderer.invoke('shell:expand', value),
    status: (value) => ipcRenderer.invoke('shell:status', value),
    drag: (stage) => ipcRenderer.invoke('shell:drag', stage),
    onState: (callback) => {
      const fn = (_event, value) => callback(value);
      ipcRenderer.on('shell:state', fn);
      return () => ipcRenderer.removeListener('shell:state', fn);
    },
    onAction: (callback) => {
      const fn = (_event, value) => callback(value);
      ipcRenderer.on('shell:action', fn);
      return () => ipcRenderer.removeListener('shell:action', fn);
    },
  },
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
  getWindowPermissions: () => ipcRenderer.invoke('windows:permissions'),
  openAccessibilitySettings: () => ipcRenderer.invoke('windows:accessibility-settings'),
  openScreenRecordingSettings: () => ipcRenderer.invoke('windows:screen-settings'),
  captureWindow: (id) => ipcRenderer.invoke('windows:capture', id),
  bindWindow: (id, allowScroll, allowInteract, allowCapture, allowFollow) =>
    ipcRenderer.invoke('windows:bind', id, allowScroll, allowInteract, allowCapture, allowFollow),
  exportReport: (content) => ipcRenderer.invoke('report:export', content),
  openExternal: (url) => ipcRenderer.invoke('links:open', url),
  saveSession: (view) => ipcRenderer.invoke('session:save', view),
  loadSession: () => ipcRenderer.invoke('session:load'),
});
