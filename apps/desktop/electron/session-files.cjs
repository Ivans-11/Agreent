const { dialog } = require('electron');

// File paths come only from native dialogs, never from renderer-supplied archives.
function registerSessionFiles(handle, engine, window) {
  const filters = [{ name: '审查会话归档', extensions: ['ars'] }];
  handle('session:save', async (view) => {
    const file = await dialog.showSaveDialog(window, {
      defaultPath: '审查会话.ars',
      filters,
    });
    if (file.canceled || !file.filePath) return false;
    await engine.request('save_session', { path: file.filePath, view });
    return true;
  });
  handle('session:load', async () => {
    const file = await dialog.showOpenDialog(window, { filters, properties: ['openFile'] });
    if (file.canceled || !file.filePaths[0]) return null;
    return engine.request('load_session', { path: file.filePaths[0] });
  });
}

module.exports = { registerSessionFiles };
