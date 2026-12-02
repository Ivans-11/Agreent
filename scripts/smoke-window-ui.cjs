// Drive the real picker and native Agent with a local fixture and deterministic service.
const { expect } = require('@playwright/test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createWindowTestService } = require('./window-test-service.cjs');

async function checkWindowStart(app, panel, fixturePage, fixture) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'agreement-picker-test-'));
  const service = await createWindowTestService();
  const original = await app.evaluate(({ app }) => app.getPath('userData'));
  try {
    // Isolate settings writes; never overwrite the user's configured model or key.
    await app.evaluate(({ app }, folder) => app.setPath('userData', folder), folder);
    await panel.evaluate(async (config) => {
      await window.agreement.request(crypto.randomUUID(), 'clear', {});
      await window.agreement.saveSettings({
        ...config,
        api_key: '',
        wire_api: 'chat',
        reasoning_effort: '',
        max_tokens: 4000,
        token_budget: 60000,
        context_window: 128000,
      });
    }, service.config);
    await fixturePage.reload();
    await fixturePage.getByRole('button', { name: '用户协议', exact: true }).waitFor();
    await panel.reload();
    await panel.waitForFunction(() => !!window.agreement);
    await panel.evaluate(() => window.agreement.shell.open('capture'));
    const dialog = panel.getByRole('dialog', { name: '审查窗口协议' });
    await dialog.getByRole('button', { name: fixture.title, exact: true }).click();
    await dialog.getByText('读取选项', { exact: true }).click();
    await dialog.getByLabel('允许截图理解与定位操作（需要视觉模型）').uncheck();
    await expect(dialog.getByRole('button', { name: '允许并开始审查' })).toBeVisible();
    assert.equal(service.steps(), 0, 'Choosing the window must not call the model');
    await panel.screenshot({ path: 'test-results/native-window-start.png' });
    await dialog.getByRole('button', { name: '允许并开始审查' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByText('窗口工具链测试：已读取协议正文。', { exact: true })).toBeVisible({
      timeout: 60000,
    });
    assert.equal(service.steps(), 7);
    assert.equal(await fixturePage.evaluate(() => window.accepted), 0);
    assert.ok(await fixturePage.evaluate(() => window.scrollY > 0));
    console.log(
      'PASS: choose window -> one start button -> native actions -> cited result (local test service)',
    );
  } finally {
    await app.evaluate(({ app }, original) => app.setPath('userData', original), original);
    await service.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
}

module.exports = { checkWindowStart };
