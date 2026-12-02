const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  safeStorage,
  desktopCapturer,
  systemPreferences,
  session,
  shell: systemShell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { EngineBridge } = require('./bridge.cjs');
const { createFloatingShell } = require('./floating.cjs');

let window,
  engine,
  settings = {
    base_url: '',
    model: '',
    api_key: '',
    max_tokens: 4000,
    token_budget: 60000,
    wire_api: 'chat',
    reasoning_effort: '',
  };
let windowChoices = new Map();
let shell;
const root = path.resolve(__dirname, '../../..');
const secureAvailable = () =>
  safeStorage.isEncryptionAvailable() &&
  (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
const configPath = () => path.join(app.getPath('userData'), 'model-settings.json');

function validateSettings(value) {
  if (
    !value ||
    typeof value.base_url !== 'string' ||
    typeof value.model !== 'string' ||
    typeof value.api_key !== 'string'
  )
    throw new Error('模型配置格式不正确');
  let url;
  try {
    url = new URL(value.base_url);
  } catch {
    throw new Error('请输入完整 API 基础地址，例如 https://服务地址/v1');
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw new Error('模型地址格式不正确');
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('远程模型服务必须使用 HTTPS');
  if (!value.model.trim() || value.model.length > 200 || value.api_key.length > 2000)
    throw new Error('请输入有效的模型名称和密钥');
  const wireApi = value.wire_api ?? 'chat';
  const effort = value.reasoning_effort ?? '';
  if (!['chat', 'responses'].includes(wireApi) || !['', 'low', 'medium', 'high'].includes(effort))
    throw new Error('接口类型或推理强度无效');
  if (
    !Number.isInteger(value.max_tokens) ||
    value.max_tokens < 512 ||
    value.max_tokens > 8000 ||
    !Number.isInteger(value.token_budget) ||
    value.token_budget < 8000 ||
    value.token_budget > 200000
  )
    throw new Error('用量限制超出支持范围');
  return {
    base_url: value.base_url.trim().replace(/\/$/, ''),
    model: value.model.trim(),
    api_key: value.api_key,
    max_tokens: value.max_tokens,
    token_budget: value.token_budget,
    wire_api: wireApi,
    reasoning_effort: effort,
  };
}

function authorize(event) {
  if (
    !window ||
    event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame
  )
    throw new Error('无效的调用来源');
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    authorize(event);
    return fn(...args);
  });
}

async function loadSettings() {
  try {
    const saved = JSON.parse(await fs.readFile(configPath(), 'utf8'));
    const key =
      saved.encrypted_key && secureAvailable()
        ? safeStorage.decryptString(Buffer.from(saved.encrypted_key, 'base64'))
        : '';
    settings = validateSettings({ ...saved, api_key: key });
  } catch {
    /* First launch or unavailable OS key store: ask user to configure again. */
  }
}

function registerHandlers() {
  handle('engine:request', (id, method, params) => {
    if (typeof id !== 'string' || id.length > 100 || !params || typeof params !== 'object')
      throw new Error('无效请求');
    if (
      ![
        'ping',
        'add_text',
        'add_url',
        'add_image',
        'remove_source',
        'clear',
        'review',
        'cancel',
      ].includes(method)
    )
      throw new Error('不允许的操作');
    if (method === 'review') params = { ...params, config: settings };
    return engine.request(method, params, id);
  });
  const importFile = async (file, requestId) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('文件路径无效');
    return engine.request('add_file', { path: file }, requestId);
  };
  handle('files:pick', async (requestId) => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [
        {
          name: '协议与图片',
          extensions: ['txt', 'md', 'pdf', 'docx', 'png', 'jpg', 'jpeg', 'webp'],
        },
      ],
    });
    return result.canceled ? null : importFile(result.filePaths[0], requestId);
  });
  handle('files:drop', importFile);
  handle('files:pdf-pages', async (pages, requestId) => {
    if (
      !Array.isArray(pages) ||
      pages.length < 1 ||
      pages.length > 5 ||
      pages.some((n) => !Number.isInteger(n) || n < 1)
    )
      throw new Error('请输入 1–5 个有效页码');
    const selected = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (selected.canceled) return [];
    return engine.request('add_pdf_pages', { path: selected.filePaths[0], pages }, requestId);
  });
  handle('settings:get', () => ({
    ...settings,
    api_key: '',
    has_key: !!settings.api_key,
    secure_storage: secureAvailable(),
  }));
  handle('settings:save', async (value) => {
    const clean = validateSettings(value);
    // Empty field retains existing key only for the same endpoint; never send a prior service's key to a new host.
    if (!clean.api_key && clean.base_url === settings.base_url) clean.api_key = settings.api_key;
    settings = clean;
    const { api_key, ...publicSettings } = settings;
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    const encrypted_key =
      api_key && secureAvailable() ? safeStorage.encryptString(api_key).toString('base64') : '';
    await fs.writeFile(configPath(), JSON.stringify({ ...publicSettings, encrypted_key }), {
      mode: 0o600,
    });
    return { persisted: !api_key || !!encrypted_key };
  });
  handle('windows:permissions', async () => {
    if (process.platform !== 'darwin')
      return { platform: process.platform, application: null, engine: null, screen_capture: null };
    const native = await engine.request('window_permissions', {});
    return {
      platform: process.platform,
      application: systemPreferences.isTrustedAccessibilityClient(false),
      engine: native.accessibility,
      screen_capture: native.screen_capture,
    };
  });
  handle('windows:accessibility-settings', async () => {
    if (process.platform !== 'darwin') return;
    systemPreferences.isTrustedAccessibilityClient(true);
    await systemShell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    );
  });
  handle('windows:list', async () => {
    let choices;
    if (
      process.platform === 'darwin' &&
      systemPreferences.getMediaAccessStatus('screen') !== 'granted'
    ) {
      choices = (await engine.request('list_windows', {})).windows;
    } else {
      const captured = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 360, height: 220 },
        fetchWindowIcons: false,
      });
      choices = captured.map((x) => ({
        id: x.id,
        name: x.name,
        thumbnail: x.thumbnail.toDataURL(),
      }));
    }
    windowChoices = new Map(
      choices.filter((x) => !shell?.isOwnWindow(x.id)).map((x) => [x.id, x.name]),
    );
    return choices
      .filter((x) => windowChoices.has(x.id))
      .map((x) => ({ id: x.id, name: x.name, thumbnail: x.thumbnail }));
  });
  handle('windows:capture', async (id) => {
    if (!windowChoices.has(id)) throw new Error('请重新选择窗口');
    const choices = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 2400, height: 1800 },
    });
    const selected = choices.find((x) => x.id === id && x.name === windowChoices.get(id));
    if (!selected || selected.thumbnail.isEmpty())
      throw new Error('窗口已关闭、改变或无法捕获，请重新选择');
    return { data: selected.thumbnail.toDataURL(), name: selected.name };
  });
  handle('windows:bind', async (id, allowScroll, allowInteract, allowCapture) => {
    if (!windowChoices.has(id)) throw new Error('请重新选择窗口');
    // The native adapter validates the selected ID, title, process and geometry during binding.
    return engine.request('add_window', {
      window_id: id,
      title: windowChoices.get(id),
      allow_scroll: allowScroll === true,
      allow_interact: allowInteract === true,
      allow_capture: allowCapture === true,
    });
  });
  handle('report:export', async (content) => {
    if (typeof content !== 'string' || content.length > 2_000_000) throw new Error('报告内容无效');
    const result = await dialog.showSaveDialog(window, {
      defaultPath: '协议审查记录.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await fs.writeFile(result.filePath, content, 'utf8');
    return true;
  });
}

app.whenReady().then(async () => {
  const icon = path.join(root, 'resources/icons/icon.png');
  if (process.platform === 'darwin') app.dock?.setIcon(icon);
  await loadSettings();
  window = new BrowserWindow({
    icon,
    width: 500,
    height: 700,
    frame: false,
    show: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    alwaysOnTop: false,
    skipTaskbar: true,
    backgroundColor: '#ffffff',
    title: '协议审查助手',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  const python = app.isPackaged
    ? path.join(
        process.resourcesPath,
        'engine',
        process.platform === 'win32' ? 'agreement-engine.exe' : 'agreement-engine',
      )
    : process.env.AGREEMENT_PYTHON ||
      path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (app.isPackaged) {
    const browserRoot = path.join(process.resourcesPath, 'browser');
    process.env.PLAYWRIGHT_BROWSERS_PATH = browserRoot;
    delete process.env.AGREEMENT_BROWSER_PATH;
    try {
      const custom = JSON.parse(
        await fs.readFile(path.join(browserRoot, 'custom-browser.json'), 'utf8'),
      );
      process.env.AGREEMENT_BROWSER_PATH = path.join(browserRoot, custom.executable);
    } catch {
      /* Use the bundled Playwright browser when no custom browser was packaged. */
    }
  }
  engine = new EngineBridge(
    python,
    app.isPackaged ? [] : ['-m', 'engine'],
    { cwd: app.isPackaged ? process.resourcesPath : root },
    (event) => {
      if (window && !window.isDestroyed()) window.webContents.send('engine:event', event);
    },
  );
  registerHandlers();
  shell = createFloatingShell(window, root);
  if (!app.isPackaged && process.env.AGREEMENT_DEV === '1')
    await window.loadURL('http://127.0.0.1:5173');
  else await window.loadFile(path.join(root, 'dist/index.html'));
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => engine?.stop());
