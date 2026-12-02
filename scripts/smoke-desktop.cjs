// Native desktop smoke check: real Electron, preload and Python, without a model service.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
  const executablePath = process.env.AGREEMENT_DESKTOP_EXECUTABLE || require('electron');
  const app = await electron.launch({
    executablePath,
    args: process.env.AGREEMENT_DESKTOP_EXECUTABLE ? [] : ['.'],
    env: { ...process.env, AGREEMENT_DEV: '0' },
    timeout: 60000,
  });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => !!window.agreement);
    const status = await page.evaluate(() =>
      window.agreement.request(crypto.randomUUID(), 'ping', {}),
    );
    assert.equal(status.platform, process.platform);
    await page.getByLabel('协议正文', { exact: true }).fill('取消续费后，剩余已购会员期限继续有效。');
    await page.getByRole('button', { name: '添加文字', exact: true }).click();
    await page.locator('.source-item').waitFor();
    assert.match(await page.locator('.original-content').innerText(), /剩余已购会员期限继续有效/);
    await page.getByRole('button', { name: '模型设置', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '清空会话', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.source-item').length === 0);
    await fs.mkdir('test-results', { recursive: true });
    await page.screenshot({ path: path.resolve('test-results/native-desktop.png') });
    console.log(`PASS: native ${status.platform} Electron, preload, engine, material import and settings`);
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
