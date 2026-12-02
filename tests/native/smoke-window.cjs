// Operate our disposable fixture through OS accessibility, not Playwright element clicks.
const { _electron: electron } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const { runWindowAgent } = require('./window-test-service.cjs');
const { checkWindowStart } = require('./smoke-window-ui.cjs');

(async () => {
  const app = await electron.launch({
    executablePath: process.env.AGREEMENT_DESKTOP_EXECUTABLE || require('electron'),
    args: process.env.AGREEMENT_DESKTOP_EXECUTABLE ? [] : ['.'],
    env: { ...process.env, AGREEMENT_DEV: '0' },
  });
  try {
    const fixture = await app.evaluate(async ({ BrowserWindow, app }, file) => {
      app.setAccessibilitySupportEnabled(true);
      const window = new BrowserWindow({
        width: 650,
        height: 600,
        title: '协议交互测试窗口',
        webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
      });
      await window.loadFile(file);
      window.show();
      window.focus();
      return { id: window.getMediaSourceId(), title: window.getTitle() };
    }, path.resolve('tests/native/fixtures/window-reader.html'));
    let page, panel;
    for (let attempt = 0; attempt < 100; attempt++) {
      page = app.windows().find((p) => p.url().endsWith('window-reader.html'));
      panel = app.windows().find((p) => p.url().endsWith('/index.html'));
      if (page && panel) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(page && panel, 'Fixture and review panel must finish opening');
    await page.getByRole('button', { name: '用户协议', exact: true }).waitFor();
    await panel.waitForFunction(() => !!window.agreement);
    const bound = await panel.evaluate(async (fixture) => {
      const choices = await window.agreement.listWindows();
      if (!choices.some((choice) => choice.id === fixture.id)) {
        throw new Error('Fixture missing from native window list');
      }
      return window.agreement.bindWindow(fixture.id, true, true, false);
    }, fixture);
    assert.equal(bound.window_target.allow_interact, true);
    assert.equal(bound.window_target.allow_capture, false);
    const python = path.resolve(
      '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
    );
    const result = await new Promise((resolve, reject) => {
      const executable = process.env.AGREEMENT_DESKTOP_EXECUTABLE;
      const child = spawn(python, ['tests/native/smoke-window.py'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          ...(executable
            ? {
                AGREEMENT_TEST_ENGINE: path.resolve(
                  path.dirname(executable),
                  '../Resources/engine/agreement-engine',
                ),
              }
            : {}),
        },
      });
      let output = '',
        error = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('Native window check timed out'));
      }, 90000);
      child.stdout.on('data', (s) => (output += s));
      child.stderr.on('data', (s) => (error += s));
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        if (error && !code) console.log(error);
        code ? reject(new Error(error)) : resolve(JSON.parse(output));
      });
      child.stdin.end(JSON.stringify(fixture));
    });
    assert.equal(await page.evaluate(() => window.accepted), 0);
    assert.ok(await page.evaluate(() => window.scrollY > 0), 'Native scroll must move the fixture');
    console.log('PASS: native window observation and reading actions', result);
    await page.reload();
    await page.getByRole('button', { name: '用户协议', exact: true }).waitFor();
    const executable = process.env.AGREEMENT_DESKTOP_EXECUTABLE;
    const packagedEngine =
      executable && path.resolve(path.dirname(executable), '../Resources/engine/agreement-engine');
    const review = await runWindowAgent(fixture, python, packagedEngine);
    assert.equal(await page.evaluate(() => window.accepted), 0);
    assert.ok(await page.evaluate(() => window.scrollY > 0));
    console.log(
      'PASS: Agent -> tool calls -> native window -> cited review (scripted service)',
      review,
    );
    await checkWindowStart(app, panel, page, fixture);
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
