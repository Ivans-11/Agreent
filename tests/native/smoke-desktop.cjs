// Native desktop smoke check: real Electron, preload and Python, without a model service.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

(async () => {
  const executablePath = process.env.AGREEMENT_DESKTOP_EXECUTABLE || require('electron');
  const app = await electron.launch({
    executablePath,
    args: process.env.AGREEMENT_DESKTOP_EXECUTABLE ? [] : ['.'],
    env: { ...process.env, AGREEMENT_DEV: '0' },
    timeout: 60000,
  });
  try {
    let page, launcher;
    for (let attempt = 0; attempt < 100; attempt++) {
      page = app.windows().find((w) => w.url().endsWith('/index.html'));
      launcher = app.windows().find((w) => w.url().endsWith('/launcher.html'));
      if (page && launcher) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!page || !launcher) throw new Error('悬浮入口或审查面板未启动');
    const levels = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((w) => ({
        title: w.getTitle(),
        top: w.isAlwaysOnTop(),
      })),
    );
    assert.equal(levels.find((w) => w.title === '协议审查悬浮入口').top, true);
    assert.equal(levels.find((w) => w.title !== '协议审查悬浮入口').top, false);
    await page.waitForFunction(() => !!window.agreement?.shell);
    await launcher.waitForLoadState();
    assert.equal(
      await page.evaluate(() => window.agreement.shell.get()).then((s) => s.visible),
      true,
      'The working panel should be visible on startup',
    );
    await fs.mkdir('test-results', { recursive: true });
    await page.screenshot({ path: path.resolve('test-results/native-working-panel.png') });
    await page.getByRole('button', { name: '隐藏', exact: true }).click();
    const before = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle() === '协议审查悬浮入口')
        .getBounds(),
    );
    if (process.platform === 'darwin') {
      // CDP mouse events do not move the OS cursor used by the drag controller.
      // Send real mouse events only inside our own launcher, then restore the cursor.
      await promisify(execFile)(
        path.resolve('.venv/bin/python'),
        [
          '-c',
          `
import Quartz as q, time, sys
x, y = map(int, sys.argv[1:])
original = q.CGEventGetLocation(q.CGEventCreate(None))
try:
    for kind, point in [
        (q.kCGEventMouseMoved, (x+28, y+28)),
        (q.kCGEventLeftMouseDown, (x+28, y+28)),
        (q.kCGEventLeftMouseDragged, (x+16, y+16)),
        (q.kCGEventLeftMouseUp, (x+16, y+16)),
    ]:
        q.CGEventPost(q.kCGHIDEventTap, q.CGEventCreateMouseEvent(None, kind, point, q.kCGMouseButtonLeft))
        time.sleep(0.08)
finally:
    q.CGWarpMouseCursorPosition(original)
`,
          String(before.x),
          String(before.y),
        ],
        { timeout: 10000 },
      );
      const after = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.getTitle() === '协议审查悬浮入口')
          .getBounds(),
      );
      assert.ok(
        before.x !== after.x || before.y !== after.y,
        'Dragging must move the native window',
      );
    }
    await launcher.getByRole('button', { name: '协议审查悬浮入口', exact: true }).click();
    await launcher.getByRole('navigation').waitFor();
    await launcher.getByRole('button', { name: '协议审查悬浮入口', exact: true }).click();
    await launcher.getByRole('navigation').waitFor({ state: 'hidden' });
    await launcher.getByRole('button', { name: '协议审查悬浮入口', exact: true }).hover();
    await launcher.getByRole('button', { name: '粘贴文本', exact: true }).waitFor();
    await launcher.screenshot({ path: path.resolve('test-results/native-floating-menu.png') });
    await launcher.getByRole('button', { name: '粘贴文本', exact: true }).click();
    const status = await page.evaluate(() =>
      window.agreement.request(crypto.randomUUID(), 'ping', {}),
    );
    assert.equal(status.platform, process.platform);
    await page
      .getByLabel('协议正文', { exact: true })
      .fill('取消续费后，剩余已购会员期限继续有效。');
    await page.getByRole('button', { name: '添加文字', exact: true }).click();
    await page.getByRole('button', { name: '展开', exact: true }).click();
    await page.locator('.original-content').waitFor();
    assert.match(await page.locator('.original-content').innerText(), /剩余已购会员期限继续有效/);
    await page.getByRole('button', { name: '模型设置', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '收起', exact: true }).click();
    await page.getByRole('button', { name: '隐藏', exact: true }).click();
    await page.evaluate(() => window.agreement.shell.status('busy'));
    await page.evaluate(() => window.agreement.shell.status('ready'));
    assert.equal(
      await page.evaluate(() => window.agreement.shell.get()).then((s) => s.visible),
      true,
      'Completed task should open a preview',
    );
    await page.getByRole('button', { name: '隐藏', exact: true }).click();
    await launcher.getByRole('button', { name: '协议审查悬浮入口', exact: true }).hover();
    await launcher.getByRole('button', { name: '查看审查', exact: true }).click();
    await page.getByRole('button', { name: '展开', exact: true }).click();
    assert.match(await page.locator('.original-content').innerText(), /剩余已购会员期限继续有效/);
    await page.getByRole('button', { name: '新建会话', exact: true }).click();
    await page.getByRole('button', { name: '不保存，直接新建', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.source-item').length === 0);
    await fs.mkdir('test-results', { recursive: true });
    await page.screenshot({ path: path.resolve('test-results/native-desktop.png') });
    console.log(
      `PASS: native ${status.platform} floating launcher, click/hover menu, import, expand, completion preview, hide/restore, settings and engine${process.platform === 'darwin' ? ', OS cursor drag' : ''}`,
    );
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
