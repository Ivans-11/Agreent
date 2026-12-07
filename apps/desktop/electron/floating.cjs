const { BrowserWindow, screen, ipcMain, Menu, app } = require('electron');
const path = require('node:path');

const { HANDLE, launcherBounds, panelBounds } = require('./floating-geometry.cjs');
const ACTIONS = new Set(['text', 'url', 'file', 'capture', 'preview', 'settings']);

function createFloatingShell(panel, root) {
  const area = screen.getPrimaryDisplay().workArea;
  let anchor = { x: area.x + area.width - 84, y: area.y + Math.round(area.height * 0.55) };
  let menuOpen = false,
    expanded = false,
    quitting = false,
    drag = null,
    phase = 'idle',
    direction = { horizontal: 'left', vertical: 'up' };
  const launcher = new BrowserWindow({
    ...anchor,
    width: HANDLE,
    height: HANDLE,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: '协议审查悬浮入口',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  launcher.setAlwaysOnTop(true, 'floating');
  panel.setAlwaysOnTop(false);
  launcher.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  panel.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  launcher.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  launcher.webContents.on('will-navigate', (e) => e.preventDefault());

  function workArea() {
    return screen.getDisplayNearestPoint(anchor).workArea;
  }
  function state() {
    return { menuOpen, expanded, phase, visible: panel.isVisible(), direction };
  }
  function broadcast() {
    for (const win of [launcher, panel])
      if (!win.isDestroyed()) win.webContents.send('shell:state', state());
  }
  function placeLauncher() {
    const layout = launcherBounds(anchor, workArea(), menuOpen);
    anchor = layout.anchor;
    direction = layout.direction;
    launcher.setBounds(layout.bounds);
  }
  function placePanel() {
    panel.setBounds(panelBounds(anchor, workArea(), expanded));
  }
  function setMenu(open) {
    menuOpen = !!open;
    placeLauncher();
    broadcast();
  }
  async function show(action = 'preview') {
    setMenu(false);
    expanded = false;
    placePanel();
    // The panel is the normal working surface. Keep the small launcher available
    // as the restore affordance only while the panel is hidden.
    launcher.hide();
    panel.show();
    panel.focus();
    panel.webContents.send('shell:action', action);
    broadcast();
  }
  function hide() {
    panel.hide();
    placeLauncher();
    launcher.showInactive();
    broadcast();
  }
  function handle(channel, callback) {
    ipcMain.handle(channel, (event, ...args) => {
      if (
        ![panel.webContents, launcher.webContents].includes(event.sender) ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new Error('无效的悬浮工具调用');
      return callback(event.sender === panel.webContents, ...args);
    });
  }
  handle('shell:get', () => state());
  handle('shell:menu', (_panel, open) => setMenu(open));
  handle('shell:open', (_panel, action) => {
    if (!ACTIONS.has(action)) throw new Error('未知操作');
    if (phase === 'busy' && !['preview', 'settings'].includes(action)) return show('preview');
    return show(action);
  });
  handle('shell:hide', () => hide());
  handle('shell:expand', (fromPanel, value) => {
    if (!fromPanel) throw new Error('仅面板可改变展开状态');
    expanded = !!value;
    placePanel();
    broadcast();
  });
  handle('shell:status', (fromPanel, value) => {
    if (!fromPanel || !['idle', 'busy', 'ready', 'error'].includes(value)) return;
    const previous = phase;
    phase = value;
    broadcast();
    // Restore the preview without stealing focus, matching explicit panel opening.
    if (previous === 'busy' && ['ready', 'error'].includes(phase) && !panel.isVisible()) {
      setMenu(false);
      expanded = false;
      placePanel();
      launcher.hide();
      panel.showInactive();
      broadcast();
    }
  });
  handle('shell:drag', (fromPanel, stage) => {
    if (fromPanel) return;
    const point = screen.getCursorScreenPoint();
    if (stage === 'start') {
      setMenu(false);
      drag = { point, anchor: { ...anchor } };
    }
    if (stage === 'move' && drag) {
      anchor = {
        x: drag.anchor.x + point.x - drag.point.x,
        y: drag.anchor.y + point.y - drag.point.y,
      };
      placeLauncher();
      if (panel.isVisible()) placePanel();
    }
    if (stage === 'end') drag = null;
  });
  launcher.webContents.on('context-menu', () =>
    Menu.buildFromTemplate([
      { label: '查看审查', click: () => show('preview') },
      { label: '模型设置', click: () => show('settings') },
      { type: 'separator' },
      { label: '退出协议审查', click: () => app.quit() },
    ]).popup({ window: launcher }),
  );
  panel.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      hide();
    }
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('activate', () => {
    if (panel.isVisible()) panel.focus();
    else show('preview');
  });
  screen.on('display-removed', () => {
    placeLauncher();
    placePanel();
  });
  screen.on('display-metrics-changed', () => {
    placeLauncher();
    placePanel();
  });
  launcher.webContents.on('did-finish-load', broadcast);
  const panelReady = new Promise((resolve) => panel.webContents.once('did-finish-load', resolve));
  const ready =
    !app.isPackaged && process.env.AGREEMENT_DEV === '1'
      ? launcher.loadURL('http://127.0.0.1:5173/launcher.html')
      : launcher.loadFile(path.join(root, 'dist/launcher.html'));
  Promise.all([ready, panelReady]).then(() => {
    placeLauncher();
    // Start in the full working page. Closing it collapses the app to the
    // floating launcher, which can restore the page without another menu step.
    show('preview');
  });
  return {
    launcher,
    show,
    hide,
    isOwnWindow: (id) => [panel, launcher].some((w) => String(w.getMediaSourceId()) === id),
  };
}

module.exports = { createFloatingShell };
